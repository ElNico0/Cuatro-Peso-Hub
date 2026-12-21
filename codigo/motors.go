package main

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	_ "embed"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

//go:embed accelerator.py
var workerCode string

func isMotor(id string) bool            { return id == "cuda" || id == "rocm" || id == "vc" }
func motorDir(root, id string) string   { return filepath.Join(root, "motor-"+id+"-291") }
func pythonPath(root, id string) string { return filepath.Join(motorDir(root, id), "python.exe") }
func motorReady(root, id string) bool {
	_, e := os.Stat(pythonPath(root, id))
	b, err := os.ReadFile(filepath.Join(motorDir(root, id), "validado"))
	return e == nil && err == nil && string(b) == id
}
func (a *aiManager) motorCommand(action, id string) {
	s := &a.status
	s.Error = ""
	if action == "remove" && id != "vc" {
		a.engine.stop(false)
		if os.RemoveAll(motorDir(a.dir, id)) != nil {
			s.Error = "Cierra las demás instancias para desinstalar el motor."
		}
		s.Installed[id] = motorReady(a.dir, id)
		return
	}
	if action != "install" || s.Installed[id] {
		return
	}
	h := machineInfo()
	if runtime.GOOS != "windows" || id == "cuda" && !h.CUDA || id == "rocm" && !h.ROCm {
		s.Error = "El motor no es compatible con este equipo."
		return
	}
	pkgs := vcSetup
	if id == "cuda" {
		pkgs = append(commonWheels, cudaWheels...)
	}
	if id == "rocm" {
		pkgs = append(commonWheels, amdWheels...)
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.cancel = cancel
	s.Busy = id
	s.Total = 0
	s.Bytes = 0
	for _, part := range pkgs {
		s.Total += part.Size
	}
	a.pending.Add(1)
	go func() {
		defer a.pending.Done()
		e := a.setupRuntime(ctx, id, pkgs)
		a.Lock()
		defer a.Unlock()
		if e != nil && ctx.Err() == nil {
			s.Error = "Instalación interrumpida. " + e.Error()
		}
		if id != "vc" {
			s.Installed[id] = motorReady(a.dir, id)
		}
		s.Busy = ""
		s.Stage = ""
		a.cancel = nil
		cancel()
	}()
}
func (a *aiManager) stage(label string) { a.Lock(); a.status.Stage = label; a.Unlock() }

// Only the pinned, purelib/platlib wheels in motor_packages.go are extracted.
// Keep one compressed package at a time. Never run pip or edit system PATH.
func unpackPackage(ctx context.Context, path, root string) error {
	if filepath.Base(path) == "rocm.tar.gz" {
		return unpackSDK(path, root)
	}
	z, e := zip.OpenReader(path)
	if e != nil {
		return e
	}
	defer z.Close()
	for _, f := range z.File {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !filepath.IsLocal(f.Name) || strings.Contains(f.Name, "\\") || f.Mode()&os.ModeSymlink != 0 {
			return errors.New("Ruta de paquete no válida")
		}
		if f.FileInfo().IsDir() {
			continue
		}
		dst := filepath.Join(root, filepath.FromSlash(f.Name))
		if e = os.MkdirAll(filepath.Dir(dst), 0700); e != nil {
			return e
		}
		src, e := f.Open()
		if e != nil {
			return e
		}
		out, e := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			src.Close()
			return e
		}
		_, e = io.Copy(out, src)
		ce := out.Close()
		src.Close()
		if e != nil {
			return e
		}
		if ce != nil {
			return ce
		}
	}
	return nil
}
func (a *aiManager) setupRuntime(ctx context.Context, id string, pkgs []component) error {
	if e := os.MkdirAll(a.dir, 0700); e != nil {
		return e
	}
	tmp, e := os.MkdirTemp(a.dir, ".motor-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(tmp)
	for i, c := range pkgs {
		a.stage("Descargando " + strings.Split(c.Name, "-")[0])
		if e = a.fetchInto(ctx, c, tmp); e != nil {
			return e
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		path := filepath.Join(tmp, c.Name)
		if id == "vc" {
			a.stage("Completa el asistente de Microsoft")
			return requestVC(path)
		}
		a.stage("Extrayendo " + strings.Split(c.Name, "-")[0])
		root := tmp
		if i > 0 {
			root = filepath.Join(tmp, "Lib", "site-packages")
		}
		if e = unpackPackage(ctx, path, root); e != nil {
			return e
		}
		if e = os.Remove(path); e != nil {
			return e
		}
	}
	if e = os.WriteFile(filepath.Join(tmp, "python312._pth"), []byte("python312.zip\n.\nLib/site-packages\nimport site\n"), 0600); e != nil {
		return e
	}
	a.stage("Comprobando PyTorch y GPU")
	check, done := context.WithTimeout(ctx, 3*time.Minute)
	defer done()
	cmd := exec.CommandContext(check, filepath.Join(tmp, "python.exe"), "-I", "-B", "-c", workerCode, id)
	background(cmd)
	cmd.Dir = tmp
	d := diagnostic{}
	cmd.Stderr = &d
	if e = cmd.Run(); e != nil {
		return d.failure()
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if e = os.WriteFile(filepath.Join(tmp, "validado"), []byte(id), 0600); e != nil {
		return e
	}
	target := motorDir(a.dir, id)
	if motorReady(a.dir, id) {
		return nil
	}
	if e = os.RemoveAll(target); e != nil {
		return e
	}
	return os.Rename(tmp, target)
}

// AMD also distributes the small Python loader as a source archive.
// Copy only its runtime package and metadata, never invoke setup.py.
func unpackSDK(path, root string) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	gz, e := gzip.NewReader(f)
	if e != nil {
		return e
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	count := 0
	for {
		h, e := tr.Next()
		if e == io.EOF {
			break
		}
		if e != nil {
			return e
		}
		name, ok := strings.CutPrefix(h.Name, "rocm-7.2.1/src/")
		if !ok || h.Typeflag != tar.TypeReg || !(strings.HasPrefix(name, "rocm_sdk/") || strings.HasPrefix(name, "rocm.egg-info/")) {
			continue
		}
		if !filepath.IsLocal(name) || h.Size > 1<<20 {
			return errors.New("Archivo de ROCm inválido")
		}
		b, e := io.ReadAll(tr)
		if e != nil {
			return e
		}
		dst := filepath.Join(root, filepath.FromSlash(name))
		if e = os.MkdirAll(filepath.Dir(dst), 0700); e != nil {
			return e
		}
		if e = os.WriteFile(dst, b, 0600); e != nil {
			return e
		}
		if name == "rocm_sdk/__init__.py" || name == "rocm_sdk/_dist_info.py" {
			count++
		}
	}
	if count != 2 {
		return errors.New("Falta el módulo ROCm")
	}
	return nil
}
