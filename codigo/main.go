package main

import (
	"crypto/rand"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed vocalia/* remova/* ui/* plantilla/* modules/*.inc
var assets embed.FS

func handler(h *Hub, host, prefix string) http.Handler {
	var lock sync.Mutex
	internal := tools(h, host, prefix)
	ui, _ := fs.Sub(assets, "ui")
	static := http.StripPrefix(prefix, http.FileServer(http.FS(ui)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		if r.Host != host || !strings.HasPrefix(r.URL.Path, prefix) {
			http.NotFound(w, r)
			return
		}
		key := strings.TrimPrefix(r.URL.Path, prefix)
		if strings.HasPrefix(key, "tool/") {
			internal(w, r)
			return
		}
		if key == "api" {
			if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host || r.Header.Get("Content-Type") != "application/json" {
				http.Error(w, "Origen no válido", 403)
				return
			}
			var q Request
			if json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768)).Decode(&q) != nil {
				http.Error(w, "Solicitud no válida", 400)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			enc := json.NewEncoder(w)
			if strings.HasPrefix(q.Action, "update-") {
				view, e := h.updates.command(q.Action, q.ID, q.Auto)
				if e != nil {
					enc.Encode(map[string]string{"error": e.Error()})
				} else {
					enc.Encode(view)
				}
				return
			}
			if q.Action == "pick" {
				path, e := chooseFile()
				if e != nil {
					enc.Encode(map[string]string{"error": e.Error()})
				} else {
					enc.Encode(map[string]string{"path": path})
				}
				return
			}
			lock.Lock()
			defer lock.Unlock()
			if e := h.apply(q); e != nil {
				enc.Encode(map[string]string{"error": e.Error()})
				return
			}
			enc.Encode(&h.State)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(key, "art/") {
			lock.Lock()
			path, ok := h.art[key]
			lock.Unlock()
			if !ok {
				http.NotFound(w, r)
				return
			}
			http.ServeFile(w, r, path)
			return
		}
		static.ServeHTTP(w, r)
	})
}
func run() error {
	mime.AddExtensionType(".js", "text/javascript")
	mime.AddExtensionType(".svg", "image/svg+xml")
	mime.AddExtensionType(".woff2", "font/woff2")
	mime.AddExtensionType(".webp", "image/webp")
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	cleanHelper(filepath.Dir(exe))
	config, e := os.UserConfigDir()
	if e != nil {
		return e
	}
	h, e := newHub(filepath.Dir(exe), filepath.Join(config, "Cuatro Peso Hub"))
	if e != nil {
		return e
	}
	ln, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return e
	}
	host := ln.Addr().String()
	prefix := "/" + rand.Text() + "/"
	start := "/" + rand.Text()
	server := http.Server{Handler: session(handler(h, host, prefix), host, prefix, start), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	defer server.Close()
	go server.Serve(ln)
	e = show("http://" + host + start)
	server.Close()
	h.ai.shutdown()
	h.vocal.shutdown()
	err := h.updates.shutdown(e == nil)
	if e != nil {
		return e
	}
	return err
}
func main() {
	runtime.LockOSThread()
	if len(os.Args) == 2 {
		switch os.Args[1] {
		case "--vocalia-cpu", "--vocalia-dml", "--vocalia-cuda", "--vocalia-rocm":
			if e := professionalChild(os.Args[1][len("--vocalia-"):]); e != nil {
				fmt.Fprintln(os.Stderr, e)
				os.Exit(1)
			}
			return
		}
	}
	if len(os.Args) == 2 && os.Args[1] == "--aplicar-hub" {
		if e := applyPending(); e != nil {
			showErr(e.Error())
		}
		return
	}
	if e := run(); e != nil {
		showErr(fmt.Sprint(e))
	}
}
