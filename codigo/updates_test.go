package main

import (
	"bytes"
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
	"testing"
	"time"
)

func TestReleaseVersion(t *testing.T) {
	for _, v := range []struct {
		tag, current string
		want         bool
	}{
		{"v1.0.1", "1.0.0", true}, {"v1.0.10", "1.0.9", true}, {"v1.1.0", "1.0.99", true},
		{"v1.0.1", "1.0.1", false}, {"v1.0.2", "1.0.11", false}, {"v1.0.1-beta", "1.0.0", false},
	} {
		if newer(v.tag, v.current) != v.want {
			t.Fatal(v)
		}
	}
	for _, name := range []string{"../fuera", "motor/../a", "motor/a:alternate", "apps/otra/app.json", "motor/./file", "codigo/a./f", "motor/\\a", "/motor/a"} {
		if allowedPath(name) {
			t.Fatal(name)
		}
	}
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func waitView(t *testing.T, u *updater, want string) {
	t.Helper()
	for i := 0; i < 500; i++ {
		v, _ := u.command("update-state", "", false)
		if v.Phase == want {
			return
		}
		if v.Phase == "error" {
			t.Fatal(v.Message)
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("Fase pendiente", want)
}
func TestRealRelease(t *testing.T) {
	path := os.Getenv("HUB_TEST_ZIP")
	if path == "" {
		t.Skip("Prueba opcional del paquete completo")
	}
	tag := os.Getenv("HUB_TEST_TAG")
	dir := t.TempDir()
	repo := os.Getenv("HUB_TEST_REPO")
	if repo == "" {
		repo = hubRepository
	}
	if err := unpack(context.Background(), path, dir, repo, tag); err != nil {
		t.Fatal(err)
	}
	b, e := os.ReadFile(filepath.Join(dir, folderName, "motor/resources/app/package.json"))
	if e != nil || !strings.Contains(string(b), tag[1:]) {
		t.Fatal("Versión del motor incorrecta")
	}
}

func TestDelta(t *testing.T) {
	for _, mode := range []string{"normal", "canal", "incompleto", "bloqueo", "sin-rango"} {
		t.Run(mode, func(t *testing.T) {
			h := fixture(t)
			u := h.updates
			v, err := u.command("update-config", "", true)
			if err != nil || !newUpdater(h.dir, h.profile).view.Auto {
				t.Fatal("preferencia", err)
			}
			tag := "v1.0.12"
			repo := v.Repo
			name := "Cuatro-Peso-Hub-" + tag + "-Windows-x64.zip"
			doc := releaseIndex{Repository: repo, Version: tag[1:]}
			var archive bytes.Buffer
			for _, path := range []string{appExe, "motor/" + appExe, "motor/resources/app/main.js", "codigo/remova/app.json", "release.json"} {
				body := []byte("nuevo")
				if path == "release.json" {
					body = []byte(fmt.Sprintf(`{"version":%q,"repository":%q}`, doc.Version, repo))
				}
				if strings.HasPrefix(path, "motor/") {
					writeTest(t, h.dir, path, body)
				}
				off := archive.Len()
				w, _ := flate.NewWriter(&archive, 6)
				w.Write(body)
				w.Close()
				doc.Files = append(doc.Files, part{path, fmt.Sprintf("%x", sha256.Sum256(body)), int64(off), int64(archive.Len() - off), int64(len(body))})
			}
			writeTest(t, h.dir, appExe, []byte("viejo"))
			writeTest(t, h.dir, "apps/propia/nota", []byte("mis archivos"))
			writeTest(t, h.dir, "codigo/obsoleto", []byte("viejo"))
			writeTest(t, h.dir, "release.json", []byte(fmt.Sprintf(`{"version":"1.0.2","repository":%q,"inventory":{"codigo/obsoleto":"%x"}}`, repo, sha256.Sum256([]byte("viejo")))))
			doc.Archive = fmt.Sprintf("%x", sha256.Sum256(archive.Bytes()))
			index, _ := json.Marshal(doc)
			asset := func(name string, data []byte) ghAsset {
				return ghAsset{Name: name, URL: "https://github.com/" + repo + "/releases/download/" + tag + "/" + name, Size: int64(len(data)), Digest: fmt.Sprintf("sha256:%x", sha256.Sum256(data)), State: "uploaded"}
			}
			a, i := asset(name, archive.Bytes()), asset("Hub-indice.json", index)
			r := ghRelease{Tag: tag, Assets: []ghAsset{a, i}}
			if mode == "canal" {
				r.Tag = "v1.0.5"
				a.URL = strings.Replace(a.URL, "/v1.0.12/", "/v1.0.5/", 1)
				i.Name = "Hub-indice-v1.0.12.json"
				i.URL = "https://github.com/" + repo + "/releases/download/v1.0.5/" + i.Name
				orphan := i
				orphan.Name = "Hub-indice-v1.0.13.json"
				orphan.URL = strings.Replace(i.URL, "1.0.12", "1.0.13", 1)
				r.Assets = []ghAsset{orphan, a, i}
			}
			if _, e := r.selectAsset("otro/proyecto"); e == nil {
				t.Fatal("Origen ajeno")
			}
			requests := 0
			u.client.Transport = transport(func(req *http.Request) (*http.Response, error) {
				var body []byte
				resp := &http.Response{StatusCode: 200, Header: http.Header{}}
				switch req.URL.String() {
				case "https://api.github.com/repos/" + repo + "/releases/latest":
					body, _ = json.Marshal(r)
				case i.URL:
					body = index
				case a.URL:
					requests++
					var start, end int
					if _, e := fmt.Sscanf(req.Header.Get("Range"), "bytes=%d-%d", &start, &end); e != nil {
						return nil, e
					}
					body = archive.Bytes()[start : end+1]
					resp.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, a.Size))
					if mode != "sin-rango" {
						resp.StatusCode = 206
					}
					if mode == "incompleto" {
						body = body[:len(body)-2]
					}
				default:
					return nil, errors.New("URL incorrecta")
				}
				resp.Body = io.NopCloser(bytes.NewReader(body))
				return resp, nil
			})
			u.command("update-check", "", false)
			waitView(t, u, "available")
			if _, e := u.command("update-install", tag, false); e == nil {
				t.Fatal("instalación prematura")
			}
			u.command("update-download", tag, false)
			if mode == "incompleto" || mode == "sin-rango" {
				waitView(t, u, "error")
				if u.temp != "" {
					t.Fatal("descarga retenida")
				}
				return
			}
			waitView(t, u, "ready")
			if requests != 3 {
				t.Fatalf("Descargó %d partes", requests)
			}
			if _, e := u.command("update-install", tag, false); e != nil {
				t.Fatal(e)
			}
			err = applyPlan(h.dir, filepath.Base(u.temp), func(from, to string) error {
				if mode == "bloqueo" && to == filepath.FromSlash("codigo/remova/app.json") {
					return errors.New("archivo bloqueado")
				}
				return os.Rename(filepath.Join(h.dir, from), filepath.Join(h.dir, to))
			})
			if (err != nil) != (mode == "bloqueo") {
				t.Fatal(err)
			}
			b, _ := os.ReadFile(filepath.Join(h.dir, appExe))
			want := "nuevo"
			if mode == "bloqueo" {
				want = "viejo"
			}
			if string(b) != want {
				t.Fatal("resultado incorrecto", string(b))
			}
			if _, e := os.Stat(filepath.Join(h.dir, "codigo/obsoleto")); os.IsNotExist(e) != (mode == "normal" || mode == "canal") {
				t.Fatal("retiro", e)
			}
			if _, e := os.Stat(filepath.Join(h.dir, "apps/propia/nota")); e != nil {
				t.Fatal(e)
			}
			if files, e := os.ReadDir(u.temp); e != nil || len(files) > 0 {
				t.Fatal("temporales", files, e)
			}
		})
	}
}
func writeTest(t *testing.T, dir, p string, b []byte) {
	path := filepath.Join(dir, p)
	if e := os.MkdirAll(filepath.Dir(path), 0700); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(path, b, 0600); e != nil {
		t.Fatal(e)
	}
}
