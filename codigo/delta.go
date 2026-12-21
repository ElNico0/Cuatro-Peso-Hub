package main

import (
	"compress/flate"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Each entry points to exactly one compressed ZIP member, without its header.
// Its SHA-256 covers the decompressed bytes, not the transport encoding.
type part struct {
	Path, Hash           string
	Offset, Packed, Size int64
}
type releaseIndex struct {
	Repository, Version, Archive string
	Files                        []part
}
type changePlan struct {
	Files  []part
	Delete []part
}

func (p changePlan) total() (n int64) {
	for _, f := range p.Files {
		n += f.Packed
	}
	return
}

var badIndex = errors.New("Hub-indice.json no es válido para el ZIP de esta versión. No se aplicaron cambios.")

func sameFile(root *os.Root, p part) bool {
	f, e := root.Open(filepath.FromSlash(p.Path))
	if e != nil {
		return false
	}
	defer f.Close()
	info, e := f.Stat()
	if e != nil || !info.Mode().IsRegular() || p.Size >= 0 && info.Size() != p.Size {
		return false
	}
	h := sha256.New()
	_, e = io.Copy(h, f)
	return e == nil && fmt.Sprintf("%x", h.Sum(nil)) == p.Hash
}
func (u *updater) compare(ctx context.Context, r ghRelease, archive ghAsset, repo string) (changePlan, error) {
	var out changePlan
	name := "Hub-indice.json"
	if r.Base != "" {
		name = "Hub-indice-" + r.Tag + ".json"
	}
	index, err := r.named(repo, name)
	if err != nil {
		return out, errors.New("No se encontró Hub-indice.json válido en GitHub. Adjunta el índice de esta compilación al Release junto al ZIP de Windows.")
	}
	if index.Size > 4<<20 {
		return out, badIndex
	}
	resp, err := u.get(ctx, index.URL)
	if err != nil {
		return out, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, index.Size+1))
	if err != nil || int64(len(b)) != index.Size || fmt.Sprintf("sha256:%x", sha256.Sum256(b)) != index.Digest {
		return out, badIndex
	}
	var doc releaseIndex
	if json.Unmarshal(b, &doc) != nil || "v"+doc.Version != r.Tag || !strings.EqualFold(doc.Repository, repo) || archive.Digest != "sha256:"+doc.Archive || len(doc.Files) > 15000 {
		return out, badIndex
	}
	root, err := os.OpenRoot(u.root)
	if err != nil {
		return out, err
	}
	defer root.Close()
	seen := map[string]bool{}
	var end, budget int64
	for _, p := range doc.Files {
		if ctx.Err() != nil {
			return out, ctx.Err()
		}
		key := strings.ToLower(p.Path)
		if !allowedPath(p.Path) || seen[key] || !shaPattern.MatchString("sha256:"+p.Hash) || p.Offset < end || p.Offset > archive.Size || p.Packed <= 0 || p.Packed > archive.Size-p.Offset || p.Size < 0 || p.Size > 2<<30-budget {
			return out, badIndex
		}
		seen[key] = true
		end = p.Offset + p.Packed
		budget += p.Size
		if !sameFile(root, p) {
			out.Files = append(out.Files, p)
		}
	}
	for _, required := range []string{appExe, "release.json", "motor/" + appExe, "motor/resources/app/main.js", "codigo/remova/app.json"} {
		if !seen[strings.ToLower(required)] {
			return out, badIndex
		}
	}
	// Only remove a retired file when it is unchanged from the installed release.
	var old struct {
		Inventory  map[string]string
		Repository string
	}
	b, err = root.ReadFile("release.json")
	if err == nil && json.Unmarshal(b, &old) == nil && strings.EqualFold(old.Repository, repo) {
		for name, hash := range old.Inventory {
			p := part{Path: name, Hash: hash, Size: -1}
			if !seen[strings.ToLower(name)] && allowedPath(name) && sameFile(root, p) {
				out.Delete = append(out.Delete, p)
			}
		}
	}
	return out, nil
}
func (u *updater) fetchChanges(ctx context.Context, a ghAsset, dir, repo, tag string) error {
	work := filepath.Join(dir, folderName)
	if err := os.Mkdir(work, 0700); err != nil {
		return err
	}
	for _, p := range u.plan.Files {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err := u.fetchPart(ctx, a, work, p); err != nil {
			return fmt.Errorf("%s · %w", p.Path, err)
		}
	}
	u.Lock()
	u.view.Phase = "extracting"
	u.Unlock()
	var release struct{ Version, Repository string }
	data, err := os.ReadFile(filepath.Join(work, "release.json"))
	if err != nil || json.Unmarshal(data, &release) != nil || "v"+release.Version != tag || !strings.EqualFold(repo, release.Repository) {
		return badIndex
	}
	plan, err := json.Marshal(u.plan)
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "plan.json"), plan, 0600)
}
func (u *updater) fetchPart(ctx context.Context, a ghAsset, work string, p part) error {
	req, err := http.NewRequestWithContext(ctx, "GET", a.URL, nil)
	if err != nil {
		return err
	}
	last := p.Offset + p.Packed - 1
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", p.Offset, last))
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("User-Agent", "Cuatro-Peso-Hub/"+hubVersion)
	resp, err := u.client.Do(req)
	if err != nil {
		return errors.New("No se pudo descargar el cambio desde GitHub.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 206 || resp.Header.Get("Content-Range") != fmt.Sprintf("bytes %d-%d/%d", p.Offset, last, a.Size) {
		return errors.New("GitHub o tu red no entregaron el tramo solicitado. Se canceló para evitar descargar el ZIP completo.")
	}
	path := filepath.Join(work, filepath.FromSlash(p.Path))
	if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	raw := &io.LimitedReader{R: resp.Body, N: p.Packed}
	dec := flate.NewReader(io.TeeReader(raw, counter{u}))
	hash := sha256.New()
	n, err := io.Copy(io.MultiWriter(file, hash), io.LimitReader(dec, p.Size+1))
	e1 := dec.Close()
	e2 := file.Close()
	if err != nil || e1 != nil || e2 != nil || n != p.Size || raw.N != 0 || fmt.Sprintf("%x", hash.Sum(nil)) != p.Hash {
		return errors.New("El archivo está incompleto o su SHA-256 es incorrecto.")
	}
	return nil
}
