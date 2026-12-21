package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"sync"
	"time"
)

type hardware struct {
	GPU, Vendor        string
	VRAM, Free, Native int64
	Backends           []string
}
type nativeProcess struct {
	sync.Mutex
	cmd       *exec.Cmd
	in        io.WriteCloser
	out       io.ReadCloser
	timer     *time.Timer
	tmp, mode string
	closed    bool
}

func (p *nativeProcess) stopLocked() {
	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	if p.cmd != nil {
		p.cmd.Process.Kill()
		p.in.Close()
		p.out.Close()
		p.cmd.Wait()
		p.cmd = nil
	}
	if p.tmp != "" {
		os.RemoveAll(p.tmp)
		p.tmp = ""
	}
}
func (p *nativeProcess) stop(closeApp bool) {
	p.Lock()
	defer p.Unlock()
	if closeApp {
		p.closed = true
	}
	p.stopLocked()
}
func (p *nativeProcess) start(mode string) error {
	if p.cmd != nil && p.mode == mode {
		return nil
	}
	p.stopLocked()
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	p.tmp, e = os.MkdirTemp("", "Vocalia-")
	if e != nil {
		return e
	}
	cmd := exec.Command(exe, "--vocalia-"+mode)
	cmd.Dir = p.tmp
	p.in, e = cmd.StdinPipe()
	if e != nil {
		return e
	}
	p.out, e = cmd.StdoutPipe()
	if e != nil {
		p.in.Close()
		return e
	}
	if e = cmd.Start(); e != nil {
		p.in.Close()
		p.out.Close()
		return e
	}
	p.cmd = cmd
	p.mode = mode
	return nil
}
func (p *nativeProcess) infer(ctx context.Context, mode string, request []byte, count int) ([]byte, error) {
	p.Lock()
	defer p.Unlock()
	if p.closed || ctx.Err() != nil {
		return nil, errors.New("cancelado")
	}
	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	if err := p.start(mode); err != nil {
		p.stopLocked()
		return nil, err
	}
	proc := p.cmd.Process
	cancel := context.AfterFunc(ctx, func() { proc.Kill() })
	response := make([]byte, 4*planes+count*8*blockSize)
	_, err := p.in.Write(request)
	if err == nil {
		_, err = io.ReadFull(p.out, response)
	}
	if !cancel() || err != nil {
		p.stopLocked()
		return nil, errors.New("no se completó la inferencia")
	}
	// Keep the same session between blocks and briefly after instrument detection.
	var idle *time.Timer
	idle = time.AfterFunc(100*time.Second, func() {
		p.Lock()
		defer p.Unlock()
		if p.timer == idle {
			p.stopLocked()
		}
	})
	p.timer = idle
	return response, nil
}
func (a *aiManager) professional(w http.ResponseWriter, r *http.Request, host string) {
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host || r.Header.Get("Content-Type") != "application/octet-stream" {
		http.Error(w, "Solicitud no válida", 400)
		return
	}
	mode := r.URL.Query().Get("mode")
	if mode == "info" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(machineInfo())
		return
	}
	if mode == "stop" {
		a.engine.stop(false)
		w.WriteHeader(204)
		return
	}
	if mode != "cpu" && mode != "dml" && mode != "cuda" && mode != "rocm" {
		http.Error(w, "Bloque de audio no válido", 400)
		return
	}
	if _, ok := nativeBundleFor(mode); !ok {
		http.Error(w, "Motor no compatible con este sistema", 400)
		return
	}
	if r.ContentLength != planes+8*blockSize {
		http.Error(w, "Bloque de audio no válido", 400)
		return
	}
	buf := make([]byte, planes+8*blockSize)
	if _, e := io.ReadFull(r.Body, buf); e != nil {
		http.Error(w, "Faltan muestras", 400)
		return
	}
	count := 0
	for _, b := range buf[:planes] {
		if b > 1 {
			http.Error(w, "Selección no válida", 400)
			return
		}
		count += int(b)
	}
	driverKey := "native"
	if mode == "cuda" || mode == "rocm" {
		driverKey = "native-" + mode
	}
	a.Lock()
	ready := a.status.Installed["pro"] && a.status.Installed[driverKey]
	a.Unlock()
	if !ready {
		if driverKey == "native" {
			http.Error(w, "Instala el modo Profesional desde Gestionar IA.", 409)
		} else {
			http.Error(w, "El motor "+mode+" no está instalado.", 409)
		}
		return
	}
	data, e := a.engine.infer(r.Context(), mode, buf, count)
	if e != nil {
		http.Error(w, "No se pudo usar el motor ("+mode+"). Comprueba la RAM disponible, los controladores GPU y Visual C++ x64 / CUDA / ROCm según corresponda.", 503)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Write(data)
}
