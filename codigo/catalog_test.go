package main

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T) *Hub {
	t.Helper()
	root := t.TempDir()
	if e := os.Mkdir(filepath.Join(root, "apps"), 0755); e != nil {
		t.Fatal(e)
	}
	h, e := newHub(root, t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	return h
}
func TestProject(t *testing.T) {
	h := fixture(t)
	r := Request{Action: "project", ID: "palabras", Item: Manifest{Name: "Mi aplicación"}}
	if e := h.apply(r); e != nil {
		t.Fatal(e)
	}
	if len(h.Apps) != 1 || h.Apps[0].Name != r.Item.Name {
		t.Fatalf("catálogo %#v", h.Apps)
	}
	if h.apply(r) == nil {
		t.Fatal("sobrescritura de proyecto")
	}
	if e := h.apply(Request{Action: "favorite", ID: r.ID}); e != nil {
		t.Fatal(e)
	}
	h2, e := newHub(h.dir, filepath.Dir(h.profile))
	if e != nil || !h2.Favorites[r.ID] {
		t.Fatal("favoritos", e)
	}
	if e = os.WriteFile(filepath.Join(h.dir, "apps", r.ID, "app.json"), []byte(`{"name":"Otra","entry":"index.html","version":"2.0"}`), 0600); e != nil {
		t.Fatal(e)
	}
	if e = h2.scan(); e != nil || len(h2.Changes) != 1 {
		t.Fatal("versiones", e)
	}
}
func TestShortcut(t *testing.T) {
	h := fixture(t)
	path := filepath.Join(t.TempDir(), "un archivo.html")
	if e := os.WriteFile(path, []byte("ok"), 0600); e != nil {
		t.Fatal(e)
	}
	r := Request{Action: "link", Item: Manifest{Name: "Externa", Entry: path}}
	if e := h.apply(r); e != nil {
		t.Fatal(e)
	}
	if h.apply(r) == nil {
		t.Fatal("acceso duplicado")
	}
	if e := h.apply(Request{Action: "remove", ID: h.Apps[0].ID}); e != nil {
		t.Fatal(e)
	}
	if len(h.Apps) != 0 || !validPath(path) {
		t.Fatal("archivo externo perdido")
	}
}
func TestInvalid(t *testing.T) {
	h := fixture(t)
	if h.apply(Request{Action: "project", ID: "../afuera", Item: Manifest{Name: "Fallo"}}) == nil {
		t.Fatal("nombre no válido aceptado")
	}
	if h.apply(Request{Action: "launch", ID: "desconocido"}) == nil {
		t.Fatal("id desconocido")
	}
	if e := os.WriteFile(filepath.Join(h.dir, "fuera.html"), []byte("test"), 0600); e != nil {
		t.Fatal(e)
	}
	if within(filepath.Join(h.dir, "apps"), "../fuera.html") {
		t.Fatal("ruta exterior aceptada")
	}
}
func TestOrigin(t *testing.T) {
	h := fixture(t)
	mux := handler(h, "localhost", "/token/")
	for _, v := range []struct {
		path, origin string
		code         int
	}{{"/token/api", "http://localhost", 200}, {"/token/api", "http://otro", 403}, {"/api", "http://localhost", 404}} {
		r := httptest.NewRequest("POST", "http://localhost"+v.path, strings.NewReader(`{"Action":"state"}`))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", v.origin)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != v.code {
			t.Fatalf("%s %s %d", v.path, v.origin, w.Code)
		}
	}
}
