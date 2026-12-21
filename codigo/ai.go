package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type component struct {
	Name, URL, Hash string
	Size            int64
}

const sourceAI = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/"

var components = map[string]component{
	"wasm": {"ort-wasm-simd-threaded.wasm", "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm", "71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4", 11210254},
	"lite": {"u2netp.onnx", sourceAI + "u2netp.onnx", "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8", 4574861},
	"full": {"u2net.onnx", sourceAI + "u2net.onnx", "8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491", 175997641},
}

var vocalParts = map[string]component{
	"ultra": ultra, "pro": mega, "native": nativeBundle,
	"multi":  {"htdemucs_6s_fp16weights.onnx", "https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx", "7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869", 136428532},
	"kara":   {"UVR_MDXNET_KARA_2.onnx", "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR_MDXNET_KARA_2.onnx", "bf32e15105a09c0f7dddd2b67346146334d6f3ecb399ed7638eba2ab07cbf5f4", 52786726},
	"wasm":   components["wasm"],
	"vocals": {"kuielab_a_vocals.onnx", "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/kuielab_a_vocals.onnx", "daba83c2ee1afee9139766ad64c9b6808d6b6f092fff04bed3338be50baac721", 29703204},
}

type aiStatus struct {
	Installed          map[string]bool
	Busy, Error, Stage string
	Bytes, Total       int64
}
type aiManager struct {
	sync.Mutex
	dir, tool string
	engine    nativeProcess
	parts     map[string]component
	status    aiStatus
	cancel    context.CancelFunc
	client    *http.Client
	pending   sync.WaitGroup
}

func newAI(dir, tool string) *aiManager {
	a := &aiManager{dir: dir, tool: tool, parts: components, client: &http.Client{Timeout: 90 * time.Minute}}
	if tool == "vocalia" {
		a.parts = vocalParts
	}
	a.status.Installed = map[string]bool{}
	for k, c := range a.parts {
		f, e := os.Stat(filepath.Join(dir, c.Name))
		a.status.Installed[k] = e == nil && f.Size() == c.Size
	}
	if tool == "vocalia" {
		for _, id := range []string{"cuda", "rocm"} {
			a.status.Installed[id] = motorReady(dir, id)
		}
	}
	return a
}
func (a *aiManager) handle(w http.ResponseWriter, r *http.Request, rest, host string) {
	w.Header().Set("Content-Security-Policy", "default-src 'self'; object-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'")
	if rest == "professional" && a.tool == "vocalia" {
		a.professional(w, r, host)
		return
	}
	if rest == "models" && r.Method == "POST" && r.Header.Get("Origin") == "http://"+host && r.Header.Get("Content-Type") == "application/json" {
		var q struct{ Action, ID string }
		if json.NewDecoder(io.LimitReader(r.Body, 512)).Decode(&q) != nil {
			http.Error(w, "Solicitud no válida", 400)
			return
		}
		a.Lock()
		defer a.Unlock()
		a.command(q.Action, q.ID)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(a.status)
		return
	}
	if r.Method != "GET" {
		http.NotFound(w, r)
		return
	}
	for key, c := range a.parts {
		if key == "native" || key == "pro" || key == "ultra" {
			continue
		}
		if rest != c.Name {
			continue
		}
		f, e := os.Open(filepath.Join(a.dir, c.Name))
		if e != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		sum := sha256.New()
		if n, e := io.Copy(sum, io.LimitReader(f, c.Size+1)); e != nil || n != c.Size || fmt.Sprintf("%x", sum.Sum(nil)) != c.Hash {
			http.Error(w, "Archivo de IA dañado. Desinstala y vuelve a instalar.", 409)
			return
		}
		if rest == components["wasm"].Name {
			w.Header().Set("Content-Type", "application/wasm")
		} else {
			w.Header().Set("Content-Type", "application/octet-stream")
		}
		http.ServeContent(w, r, c.Name, time.Time{}, f)
		return
	}
	if rest == "models" {
		http.NotFound(w, r)
		return
	}
	if rest == "" {
		rest = "index.html"
	}
	if rest == "inter.woff2" {
		b, _ := assets.ReadFile("ui/inter.woff2")
		w.Header().Set("Content-Type", "font/woff2")
		w.Write(b)
		return
	}
	b, err := assets.ReadFile(a.tool + "/" + rest)
	if a.tool == "vocalia" && (rest == "ort.wasm.min.js" || rest == "ort-wasm-simd-threaded.mjs") {
		b, err = assets.ReadFile("remova/" + rest)
	}
	if err != nil {
		http.NotFound(w, r)
		return
	}
	switch filepath.Ext(rest) {
	case ".js", ".mjs":
		w.Header().Set("Content-Type", "text/javascript")
	case ".css":
		w.Header().Set("Content-Type", "text/css")
	case ".html":
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
	case ".jpg":
		w.Header().Set("Content-Type", "image/jpeg")
	default:
		http.NotFound(w, r)
		return
	}
	w.Write(b)
}
func (a *aiManager) hasModel() bool {
	for id, installed := range a.status.Installed {
		if installed && id != "wasm" && id != "native" && id != "pro" && id != "ultra" && !isMotor(id) {
			return true
		}
	}
	return false
}
func (a *aiManager) command(action, id string) {
	s := &a.status
	if action == "cancel" && a.cancel != nil {
		a.cancel()
		return
	}
	if a.tool == "vocalia" && isMotor(id) && a.cancel == nil {
		a.motorCommand(action, id)
		return
	}
	if _, ok := a.parts[id]; a.cancel != nil || id == "wasm" || id == "native" || !ok {
		return
	}
	s.Error = ""
	driver := "wasm"
	if id == "pro" || id == "ultra" {
		driver = "native"
	}
	switch action {
	case "remove":
		if id == "pro" || id == "ultra" {
			a.engine.stop(false)
		}
		if err := a.remove(id); err != nil {
			s.Error = err.Error()
			return
		}
		if (driver == "native" && !s.Installed["ultra"] && !s.Installed["pro"]) || (driver == "wasm" && !a.hasModel()) {
			if err := a.remove(driver); err != nil {
				s.Error = err.Error()
			}
		}
	case "install":
		s.Busy = id
		s.Total = 0
		s.Bytes = 0
		var list []string
		for _, k := range []string{driver, id} {
			if !s.Installed[k] {
				list = append(list, k)
				s.Total += a.parts[k].Size
			}
		}
		ctx, cancel := context.WithCancel(context.Background())
		a.cancel = cancel
		a.pending.Add(1)
		go func() {
			defer a.pending.Done()
			var err error
			for _, k := range list {
				if err = a.fetch(ctx, a.parts[k]); err != nil {
					break
				}
				a.Lock()
				s.Installed[k] = true
				a.Unlock()
			}
			a.Lock()
			defer a.Unlock()
			if err != nil {
				if (driver == "native" && !s.Installed["ultra"] && !s.Installed["pro"]) || (driver == "wasm" && !a.hasModel()) {
					a.remove(driver)
				}
				if ctx.Err() == nil {
					s.Error = "No se completó la instalación. Comprueba tu conexión y el espacio disponible. " + err.Error()
				}
			}
			cancel()
			a.cancel = nil
			s.Busy = ""
		}()
	}
}
func (a *aiManager) remove(k string) error {
	e := os.Remove(filepath.Join(a.dir, a.parts[k].Name))
	if e != nil && !os.IsNotExist(e) {
		return errors.New("No se pudo quitar el archivo. Cierra otras instancias e inténtalo otra vez.")
	}
	a.status.Installed[k] = false
	return nil
}
func (a *aiManager) Write(b []byte) (int, error) {
	a.Lock()
	a.status.Bytes += int64(len(b))
	a.Unlock()
	return len(b), nil
}
func (a *aiManager) fetch(ctx context.Context, c component) error { return a.fetchInto(ctx, c, a.dir) }
func (a *aiManager) fetchInto(ctx context.Context, c component, dir string) error {
	if e := os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	req, e := http.NewRequestWithContext(ctx, "GET", c.URL, nil)
	if e != nil {
		return e
	}
	resp, e := a.client.Do(req)
	// Retry transient failures once, before writing any bytes.
	if e != nil || resp.StatusCode == 408 || resp.StatusCode >= 500 {
		if resp != nil {
			resp.Body.Close()
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
		resp, e = a.client.Do(req.Clone(ctx))
	}
	if e != nil {
		return errors.New("No se pudo contactar con el servidor.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	f, e := os.CreateTemp(dir, ".instalar-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	sum := sha256.New()
	n, e := io.Copy(io.MultiWriter(f, sum, a), io.LimitReader(resp.Body, c.Size+1))
	ce := f.Close()
	if e != nil || ce != nil || n != c.Size || fmt.Sprintf("%x", sum.Sum(nil)) != c.Hash {
		return errors.New("El archivo no superó la comprobación SHA-256.")
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return os.Rename(f.Name(), filepath.Join(dir, c.Name))
}

func (a *aiManager) shutdown() {
	a.Lock()
	if a.cancel != nil {
		a.cancel()
	}
	a.Unlock()
	a.pending.Wait()
	a.engine.stop(true)
}
