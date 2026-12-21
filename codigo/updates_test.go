package main

import (
	"archive/zip"
	"bytes"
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
func sampleZip(t *testing.T, repo, tag string) []byte {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for _, name := range []string{appExe, "motor/" + appExe, "motor/resources/app/main.js", "motor/resources/app/package.json", "motor/Cuatro Peso Hub_wer.dll", "codigo/ui/logo.ico", "LEEME.txt", "apps/melodia/app.json", "apps/pixora/app.json", "apps/subtoma/app.json", "apps/dialogos/app.json", "apps/melodia/bin/ffmpeg.exe", "apps/melodia/bin/yt-dlp.exe", "apps/melodia/bin/deno.exe", "apps/melodia/bin/ffprobe.exe", "release.json"} {
		f, e := w.Create(folderName + "/" + name)
		if e != nil {
			t.Fatal(e)
		}
		if name == "release.json" {
			fmt.Fprintf(f, `{"version":%q,"repository":%q}`, tag[1:], repo)
		} else {
			fmt.Fprint(f, "nuevo")
		}
	}
	if e := w.Close(); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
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
func TestReleaseFlow(t *testing.T) {
	for _, corrupt := range []bool{true, false} {
		h := fixture(t)
		u := h.updates
		v, err := u.command("update-config", "", true)
		if err != nil || !newUpdater(h.dir, h.profile).view.Auto {
			t.Fatal("preferencia", err)
		}
		tag := "v1.0.1"
		repo := v.Repo
		name := "Cuatro-Peso-Hub-" + tag + "-Windows-x64.zip"
		data := sampleZip(t, repo, tag)
		a := ghAsset{Name: name, URL: "https://github.com/" + repo + "/releases/download/" + tag + "/" + name, Size: int64(len(data)), Digest: fmt.Sprintf("sha256:%x", sha256.Sum256(data)), State: "uploaded"}
		r := ghRelease{Tag: tag, Assets: []ghAsset{a}}
		if _, e := r.selectAsset("otro/proyecto"); e == nil {
			t.Fatal("Origen ajeno")
		}
		if corrupt {
			data[0] ^= 1
		}
		u.client.Transport = transport(func(req *http.Request) (*http.Response, error) {
			var body []byte
			switch req.URL.String() {
			case "https://api.github.com/repos/" + repo + "/releases/latest":
				body, _ = json.Marshal(r)
			case a.URL:
				body = data
			default:
				return nil, errors.New("URL incorrecta")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
		})
		u.command("update-check", "", false)
		waitView(t, u, "available")
		if _, e := u.command("update-install", tag, false); e == nil {
			t.Fatal("instalación prematura")
		}
		u.command("update-download", tag, false)
		if corrupt {
			waitView(t, u, "error")
			if u.temp != "" {
				t.Fatal("archivo corrupto retenido")
			}
			continue
		}
		waitView(t, u, "ready")
		if _, e := u.command("update-install", tag, false); e != nil {
			t.Fatal(e)
		}
		if err := u.shutdown(false); err != nil {
			t.Fatal(err)
		}
	}
}
func TestSwapAndRecovery(t *testing.T) {
	for _, blocked := range []bool{true, false} {
		root, stage, backup := t.TempDir(), t.TempDir(), t.TempDir()
		for _, d := range []string{root, stage} {
			os.Mkdir(filepath.Join(d, "apps"), 0700)
			for _, name := range managed {
				if e := os.WriteFile(filepath.Join(d, name), []byte(d), 0600); e != nil {
					t.Fatal(e)
				}
			}
		}
		custom := filepath.Join(root, "apps", "proyecto")
		os.Mkdir(custom, 0700)
		err := swap(root, stage, backup, func(src, dst string) error {
			if blocked && src == filepath.Join(stage, "apps/pixora") {
				return errors.New("bloqueado")
			}
			return os.Rename(src, dst)
		})
		if (err != nil) != blocked {
			t.Fatal(err)
		}
		if _, e := os.Stat(custom); e != nil {
			t.Fatal(e)
		}
		for _, name := range managed {
			b, e := os.ReadFile(filepath.Join(root, name))
			want := stage
			if blocked {
				want = root
			} else if old, e := os.ReadFile(filepath.Join(backup, name)); e != nil || string(old) != root {
				t.Fatal("Respaldo incorrecto", name)
			}
			if e != nil || string(b) != want {
				t.Fatal("Error en intercambio", name)
			}
		}
	}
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
