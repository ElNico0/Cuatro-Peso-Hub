package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"io"
	"local.cuatropeso/hub/melodia"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
)

func builtin(id string) bool {
	switch id {
	case "cuatro-bot", "enlace", "vocalia", "remova", "melodia", "pixora", "dialogos", "subtoma":
		return true
	}
	return false
}

// A one-use bootstrap URL grants a cookie scoped to this window's runtime.
func session(next http.Handler, host, prefix, start string) http.Handler {
	secret := rand.Text()
	var redeemed atomic.Bool
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.NotFound(w, r)
			return
		}
		if r.URL.Path == start && r.Method == "GET" && redeemed.CompareAndSwap(false, true) {
			http.SetCookie(w, &http.Cookie{Name: "cp", Value: secret, Path: prefix, HttpOnly: true, SameSite: http.SameSiteStrictMode})
			w.Header().Set("Cache-Control", "no-store")
			http.Redirect(w, r, prefix, 302)
			return
		}
		cookie, err := r.Cookie("cp")
		if err != nil || cookie.Value != secret {
			http.NotFound(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func tools(h *Hub, host, prefix string) http.HandlerFunc {
	base := prefix + "tool/"
	remover := h.ai
	music := melodia.Handler(host, base+"melodia/")
	var lock sync.Mutex
	draft := filepath.Join(filepath.Dir(h.profile), "subtoma.json")
	return func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.URL.Path, base)
		if key == "draft" && r.Method == "POST" && r.Header.Get("Origin") == "http://"+host {
			b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16<<20))
			if err != nil || !json.Valid(b) {
				http.Error(w, "Datos no válidos", 400)
				return
			}
			lock.Lock()
			defer lock.Unlock()
			if os.WriteFile(draft+".tmp", b, 0600) != nil || os.Rename(draft+".tmp", draft) != nil {
				http.Error(w, "Error al guardar", 500)
				return
			}
			w.WriteHeader(204)
			return
		}
		id, rest, ok := strings.Cut(key, "/")
		if !ok || !builtin(id) {
			http.NotFound(w, r)
			return
		}
		if (rest == "" || rest == "index.html") && r.Header.Get("Sec-Fetch-Dest") != "iframe" {
			http.NotFound(w, r)
			return
		}
		if id == "cuatro-bot" {
			h.bot.handle(w, r, rest, host, h.dir)
			return
		}
		if id == "enlace" {
			h.link.desktop(w, r, rest, host)
			return
		}
		if id == "vocalia" {
			if rest == "mp3" {
				melodia.VocalMP3(w, r, host)
				return
			}
			h.vocal.handle(w, r, rest, host)
			return
		}
		if id == "remova" {
			remover.handle(w, r, rest, host)
			return
		}
		if id == "melodia" {
			music(w, r)
			return
		}
		if rest != "" || r.Method != "GET" {
			http.NotFound(w, r)
			return
		}
		b, err := assets.ReadFile("modules/" + id + ".inc")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if id == "subtoma" {
			lock.Lock()
			saved, _ := os.ReadFile(draft)
			lock.Unlock()
			if json.Valid(saved) {
				var safe bytes.Buffer
				json.HTMLEscape(&safe, saved)
				b = bytes.Replace(b, []byte(`id="draft">null`), append([]byte(`id="draft">`), safe.Bytes()...), 1)
			}
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'")
		w.Write(b)
	}
}
