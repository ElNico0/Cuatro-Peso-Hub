package main

import (
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVocaliaInstall(t *testing.T) {
	root := t.TempDir()
	remova := filepath.Join(root, "Remova")
	if err := os.Mkdir(remova, 0700); err != nil {
		t.Fatal(err)
	}
	original := filepath.Join(remova, components["wasm"].Name)
	if err := os.WriteFile(original, []byte("untouched"), 0600); err != nil {
		t.Fatal(err)
	}
	a := newAI(filepath.Join(root, "Vocalia"), "vocalia")
	if a.status.Installed["vocals"] || len(a.parts) != len(vocalParts)+len(extraNativeParts()) || a.parts["vocals"].Size == 0 {
		t.Fatal("unexpected initial state")
	}
	origParts := a.parts
	a.parts = map[string]component{}
	for id, c := range origParts {
		c.Hash = fmt.Sprintf("%x", sha256.Sum256([]byte(id)))
		c.Size = int64(len(id))
		a.parts[id] = c
	}
	run := func(action, id string) {
		a.Lock()
		a.command(action, id)
		a.Unlock()
		a.pending.Wait()
	}
	bad := true
	a.client.Transport = transport(func(req *http.Request) (*http.Response, error) {
		body := "wasm"
		for id, c := range a.parts {
			if req.URL.String() == c.URL {
				body = id
			}
		}
		if req.URL.String() == a.parts["vocals"].URL {
			body = "vocals"
			if bad {
				body = "broken"
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	run("install", "lite")
	if _, err := os.Stat(a.dir); !os.IsNotExist(err) {
		t.Fatal("accepted unrelated model")
	}
	run("install", "vocals")
	if files, err := os.ReadDir(a.dir); err != nil || len(files) != 0 || a.status.Error == "" {
		t.Fatal("corrupt model accepted or temporary files left behind")
	}
	bad = false
	run("install", "vocals")
	if !a.status.Installed["wasm"] || !a.status.Installed["vocals"] || a.status.Error != "" || a.status.Bytes != a.status.Total {
		t.Fatal(a.status)
	}
	run("install", "pro")
	if !a.status.Installed["pro"] || !a.status.Installed["native"] {
		t.Fatal(a.status)
	}
	run("install", "native-cuda")
	if !a.status.Installed["native-cuda"] || !a.status.Installed["native"] {
		t.Fatal(a.status)
	}
	run("remove", "native-cuda")
	if a.status.Installed["native-cuda"] || !a.status.Installed["pro"] || !a.status.Installed["native"] {
		t.Fatal(a.status)
	}
	run("remove", "pro")
	if a.status.Installed["native"] || !a.status.Installed["wasm"] {
		t.Fatal(a.status)
	}
	run("install", "multi")
	run("install", "kara")
	run("remove", "vocals")
	if !a.status.Installed["wasm"] || !a.status.Installed["multi"] || !a.status.Installed["kara"] {
		t.Fatal("removing one model removed others")
	}
	run("remove", "multi")
	if !a.status.Installed["wasm"] {
		t.Fatal("removed shared engine")
	}
	run("remove", "kara")
	if files, err := os.ReadDir(a.dir); err != nil || len(files) != 0 {
		t.Fatal("incomplete uninstall")
	}
	if data, err := os.ReadFile(original); err != nil || string(data) != "untouched" {
		t.Fatal("affected Remova")
	}
}
