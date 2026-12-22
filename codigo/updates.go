package main

import (
	"context"

	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Set by the release builder. A release is pinned to its own public repository.
var hubVersion = "1.0.11"
var hubRepository = "ElNico0/Cuatro-Peso-Hub"
var repoPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}$`)
var tagPattern = regexp.MustCompile(`^v(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$`)
var shaPattern = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)

const maxArchive = 1024 << 20

func normalizeRepo(s string) string {
	s = strings.TrimSuffix(strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(s), "https://github.com/"), "/"), ".git")
	if !repoPattern.MatchString(s) || strings.HasSuffix(s, "/.") || strings.HasSuffix(s, "/..") {
		return ""
	}
	return s
}
func newer(tag, current string) bool {
	a, b := tagPattern.FindStringSubmatch(tag), tagPattern.FindStringSubmatch("v"+current)
	if a == nil || b == nil {
		return false
	}
	for i := 1; i < 4; i++ {
		x, _ := strconv.Atoi(a[i])
		y, _ := strconv.Atoi(b[i])
		if x != y {
			return x > y
		}
	}
	return false
}

type ghAsset struct {
	Name, State, Digest string
	Size                int64
	URL                 string `json:"browser_download_url"`
}
type ghRelease struct {
	Tag               string `json:"tag_name"`
	Base              string `json:"-"`
	Draft, Prerelease bool
	Assets            []ghAsset
}

// Older clients still see the original tag. Prefer the highest complete pair
// under that tag. Never use an asset's URL outside the verified release.
func (r ghRelease) bestBuild(repo string) ghRelease {
	best := r
	for _, a := range r.Assets {
		if !strings.HasPrefix(a.Name, "Hub-indice-v") || !strings.HasSuffix(a.Name, ".json") {
			continue
		}
		tag := strings.TrimSuffix(strings.TrimPrefix(a.Name, "Hub-indice-"), ".json")
		if !newer(tag, best.Tag[1:]) {
			continue
		}
		candidate := r
		candidate.Base = r.Tag
		candidate.Tag = tag
		if _, e := candidate.named(repo, a.Name); e != nil {
			continue
		}
		if _, e := candidate.selectAsset(repo); e == nil {
			best = candidate
		}
	}
	return best
}
func (r ghRelease) selectAsset(repo string) (ghAsset, error) {
	return r.named(repo, "Cuatro-Peso-Hub-"+r.Tag+"-Windows-x64.zip")
}
func (r ghRelease) named(repo, name string) (ghAsset, error) {
	base := r.Tag
	if r.Base != "" {
		base = r.Base
	}
	if tagPattern.MatchString(r.Tag) && tagPattern.MatchString(base) && !r.Draft && !r.Prerelease {
		for _, a := range r.Assets {
			if a.Name == name && a.State == "uploaded" && a.Size > 0 && a.Size <= maxArchive && shaPattern.MatchString(a.Digest) && strings.EqualFold(a.URL, "https://github.com/"+repo+"/releases/download/"+base+"/"+name) {
				return a, nil
			}
		}
	}
	return ghAsset{}, errors.New("La publicación no incluye un ZIP o índice válido. Revisa GitHub Releases.")
}

type updateConfig struct {
	Auto bool
}
type updateView struct {
	updateConfig
	Version, Phase, Tag, Message string
	Repo                         string
	Bytes, Size                  int64
	Count                        int
}
type updater struct {
	sync.Mutex
	view               updateView
	root, config, temp string
	asset              ghAsset
	plan               changePlan
	pending            sync.WaitGroup
	cancel             context.CancelFunc
	client             *http.Client
}

func newUpdater(root, profile string) *updater {
	u := &updater{root: root, config: filepath.Join(filepath.Dir(profile), "actualizaciones.json")}
	u.view.Version = hubVersion
	u.view.Phase = "idle"
	b, _ := os.ReadFile(u.config)
	json.Unmarshal(b, &u.view.updateConfig)
	u.view.Repo = normalizeRepo(hubRepository)
	u.client = &http.Client{CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) > 5 || req.URL.Scheme != "https" || req.URL.User != nil || req.URL.Port() != "" {
			return http.ErrUseLastResponse
		}
		switch req.URL.Hostname() {
		case "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com":
			return nil
		}
		return http.ErrUseLastResponse
	}}
	return u
}
func (u *updater) command(action, id string, auto bool) (updateView, error) {
	u.Lock()
	defer u.Unlock()
	v := &u.view
	if action == "update-state" {
		return *v, nil
	}
	if v.Phase == "closing" {
		return *v, errors.New("Instalación en curso.")
	}
	if action == "update-cancel" && u.cancel != nil {
		u.cancel()
		return *v, nil
	}
	if u.cancel != nil {
		return *v, errors.New("Espera a que termine la operación actual.")
	}
	switch action {
	case "update-config":
		c := updateConfig{auto}
		b, _ := json.Marshal(c)
		if err := os.WriteFile(u.config, b, 0600); err != nil {
			return *v, errors.New("No se pudo guardar la configuración.")
		}
		v.updateConfig = c
	case "update-check":
		if v.Repo == "" {
			return *v, errors.New("Revisa el repositorio configurado en la compilación.")
		}
		u.reset()
		v.Phase = "checking"
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		u.cancel = cancel
		go u.check(ctx, v.Repo)
	case "update-download":
		if v.Phase != "available" || id != v.Tag {
			return *v, errors.New("Busca la actualización de nuevo.")
		}
		v.Phase = "downloading"
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		u.cancel = cancel
		u.pending.Add(1)
		go u.download(ctx, u.asset, v.Repo, v.Tag)
	case "update-install":
		if v.Phase != "ready" || id != v.Tag || u.temp == "" {
			return *v, errors.New("Descarga y verifica el paquete primero.")
		}
		v.Phase = "closing"
	case "update-discard":
		u.reset()
	default:
		return *v, errors.New("Acción no válida.")
	}
	return *v, nil
}
func (u *updater) reset() {
	if u.temp != "" {
		os.RemoveAll(u.temp)
		u.temp = ""
	}
	u.view.Phase = "idle"
	u.view.Message = ""
	u.view.Tag = ""
	u.view.Bytes = 0
	u.view.Size = 0
	u.asset = ghAsset{}
	u.plan = changePlan{}
	u.view.Count = 0
}
func (u *updater) get(ctx context.Context, url string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Cuatro-Peso-Hub/"+hubVersion)
	resp, err := u.client.Do(req)
	if err != nil {
		return nil, errors.New("No se pudo conectar con GitHub. Revisa tu conexión.")
	}
	if resp.StatusCode == http.StatusOK {
		return resp, nil
	}
	resp.Body.Close()
	switch resp.StatusCode {
	case 404:
		return nil, errors.New("Revisa la dirección y que el repositorio sea público y tenga una versión publicada.")
	case 403, 429:
		return nil, errors.New("GitHub ha limitado las consultas. Vuelve a intentarlo más tarde.")
	}
	return nil, fmt.Errorf("GitHub respondió con el código %d.", resp.StatusCode)
}
func (u *updater) finish(ctx context.Context, err error) {
	if ctx.Err() != nil {
		err = errors.New("Se agotó el tiempo. Inténtalo de nuevo.")
	}
	if ctx.Err() == context.Canceled {
		u.reset()
		err = nil
	}
	if err != nil {
		u.reset()
		u.view.Phase = "error"
		u.view.Message = err.Error()
	}
	u.cancel()
	u.cancel = nil
}
func (u *updater) check(ctx context.Context, repo string) {
	var r ghRelease
	resp, err := u.get(ctx, "https://api.github.com/repos/"+repo+"/releases/latest")
	if err == nil {
		defer resp.Body.Close()
		if json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&r) != nil || !tagPattern.MatchString(r.Tag) || r.Draft || r.Prerelease {
			err = errors.New("Se esperaba una versión estable con etiqueta v1.0.1 o similar.")
		}
	}
	if err == nil {
		r = r.bestBuild(repo)
	}
	var zipAsset ghAsset
	var plan changePlan
	if err == nil && newer(r.Tag, hubVersion) {
		zipAsset, err = r.selectAsset(repo)
		if err == nil {
			plan, err = u.compare(ctx, r, zipAsset, repo)
		}
	}
	u.Lock()
	defer u.Unlock()
	if err == nil {
		u.view.Tag = r.Tag
		u.view.Phase = "current"
		if newer(r.Tag, hubVersion) {
			u.asset = zipAsset
			u.plan = plan
			u.view.Size = plan.total()
			u.view.Count = len(plan.Files) + len(plan.Delete)
			u.view.Phase = "available"
		}
	}
	u.finish(ctx, err)
}

type counter struct{ u *updater }

func (c counter) Write(b []byte) (int, error) {
	c.u.Lock()
	c.u.view.Bytes += int64(len(b))
	c.u.Unlock()
	return len(b), nil
}
func (u *updater) download(ctx context.Context, a ghAsset, repo, tag string) {
	defer u.pending.Done()
	dir, err := os.MkdirTemp(u.root, ".hub-")
	if err != nil {
		err = errors.New("Extrae el Hub en una carpeta donde puedas escribir.")
	}
	if err == nil {
		err = u.fetchChanges(ctx, a, dir, repo, tag)
	}
	u.Lock()
	defer u.Unlock()
	if err == nil && ctx.Err() == nil {
		u.temp = dir
		u.view.Phase = "ready"
	} else if dir != "" {
		os.RemoveAll(dir)
	}
	u.finish(ctx, err)
}
