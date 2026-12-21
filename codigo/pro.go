package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

type hardware struct {
	GPU                     string
	VRAM, Free, Native, RAM int64
	Adapter                 int
	GPUs                    []graphics
	WinBuild                uint32
	CUDA, ROCm, VC          bool
}
type nativeProcess struct {
	sync.Mutex
	cmd              *exec.Cmd
	in               io.WriteCloser
	out              io.ReadCloser
	timer            *time.Timer
	tmp, mode, model string
	diag             diagnostic
	closed           bool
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
func (p *nativeProcess) start(mode, model, dir string) error {
	if p.cmd != nil && p.mode == mode && p.model == model {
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
	cmd := exec.Command(exe, "--vocalia-"+mode, model)
	if mode == "cuda" || mode == "rocm" {
		spec, n := modelSpec(model)
		cmd = exec.Command(pythonPath(dir, mode), "-I", "-B", "-c", workerCode, mode, filepath.Join(dir, spec.Name), spec.Hash, strconv.Itoa(n))
		background(cmd)
	}
	p.diag = diagnostic{}
	cmd.Stderr = &p.diag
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
	p.model = model
	return nil
}
func (p *nativeProcess) infer(ctx context.Context, mode, model, dir string, request []byte, count, n int) ([]byte, error) {
	p.Lock()
	defer p.Unlock()
	if p.closed || ctx.Err() != nil {
		return nil, errors.New("cancelado")
	}
	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	if err := p.start(mode, model, dir); err != nil {
		p.stopLocked()
		return nil, err
	}
	proc := p.cmd.Process
	cancel := context.AfterFunc(ctx, func() { proc.Kill() })
	response := make([]byte, 4*n+count*8*blockSize)
	_, err := p.in.Write(request)
	if err == nil {
		_, err = io.ReadFull(p.out, response)
	}
	if !cancel() || err != nil {
		p.stopLocked()
		if ctx.Err() != nil {
			return nil, errors.New("tiempo de espera agotado o cancelado")
		}
		return nil, p.diag.failure()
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
	model := r.URL.Query().Get("model")
	if model == "" {
		model = "pro"
	}
	_, n := modelSpec(model)
	if n == 0 || (mode != "cpu" && mode != "dml" && mode != "cuda" && mode != "rocm") || r.ContentLength != int64(n+8*blockSize) {
		http.Error(w, "Bloque de audio no válido", 400)
		return
	}
	buf := make([]byte, n+8*blockSize)
	if _, e := io.ReadFull(r.Body, buf); e != nil {
		http.Error(w, "Faltan muestras", 400)
		return
	}
	count := 0
	for _, b := range buf[:n] {
		if b > 1 {
			http.Error(w, "Selección no válida", 400)
			return
		}
		count += int(b)
	}
	a.Lock()
	ready := a.status.Installed[model] && a.status.Installed["native"] && (mode == "cpu" || mode == "dml" || a.status.Installed[mode])
	a.Unlock()
	if !ready {
		http.Error(w, "Revisa el modelo y el motor en Gestionar IA.", 409)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Minute)
	defer cancel()
	data, e := a.engine.infer(ctx, mode, model, a.dir, buf, count, n)
	if e != nil {
		http.Error(w, strings.ToUpper(mode)+" · "+e.Error(), 503)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Write(data)
}

type graphics struct {
	Name   string
	VRAM   int64
	Vendor uint32
	Index  int
}

func (h *hardware) addGPU(g graphics) {
	h.GPUs = append(h.GPUs, g)
	if h.GPU == "" || g.VRAM > h.VRAM {
		h.GPU = g.Name
		h.VRAM = g.VRAM
		h.Adapter = g.Index
	}
	if g.Vendor == 0x10de {
		h.CUDA = true
	}
	if h.WinBuild >= 22000 && g.Vendor == 0x1002 {
		name := strings.ToUpper(strings.Join(strings.Fields(g.Name), " "))
		for _, part := range []string{"RX 9070", "RX 9070 XT", "PRO R9700", "RX 9060 XT", "RX 7900 XTX", "PRO W7900", "PRO W7900 DUAL SLOT", "RX 7700"} {
			if strings.HasSuffix(name, " "+part) {
				h.ROCm = true
			}
		}
	}
}

var ultra = component{"bs_roformer_sw_6stem_dml.onnx", "https://github.com/tucktuckg00se/intersect-stem-models/releases/download/v0.2.2/bs_roformer_sw_6stem_dml.onnx", "4ceeb595ba701e2ac2bda758c5333ed9736e27644259aa4d77f924aceead26ac", 756271929}

func modelSpec(id string) (component, int) {
	switch id {
	case "ultra":
		return ultra, 6
	case "pro":
		return mega, planes
	}
	return component{}, 0
}

type diagnostic struct{ tail string }

func (d *diagnostic) Write(b []byte) (int, error) {
	d.tail += string(b)
	if len(d.tail) > 2048 {
		d.tail = d.tail[len(d.tail)-2048:]
	}
	return len(b), nil
}
func (d *diagnostic) failure() error {
	lines := strings.Split(strings.TrimSpace(d.tail), "\n")
	reason := strings.TrimSpace(lines[len(lines)-1])
	for _, line := range lines {
		if strings.HasPrefix(line, "panic:") {
			reason = line
			break
		}
	}
	if reason == "" {
		reason = "El proceso se cerró. Comprueba el controlador, la memoria y Visual C++ x64."
	}
	if len(reason) > 320 {
		reason = reason[:320]
	}
	return fmt.Errorf("%s", reason)
}
