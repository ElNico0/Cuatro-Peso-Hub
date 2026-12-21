package main

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const appExe = "Cuatro Peso Hub.exe"
const folderName = "Cuatro Peso Hub"

var managed = []string{appExe, "motor", "codigo", "apps/melodia", "apps/pixora", "apps/dialogos", "apps/subtoma", "LEEME.txt", "release.json"}

func allowedPath(p string) bool {
	if !fs.ValidPath(p) || !filepath.IsLocal(filepath.FromSlash(p)) || strings.ContainsAny(p, "\\:\x00") {
		return false
	}
	for _, part := range strings.Split(p, "/") {
		if strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") {
			return false
		}
	}
	for _, name := range managed {
		if p == name || strings.HasPrefix(p, name+"/") {
			return true
		}
	}
	return false
}
func unpack(ctx context.Context, archive, dir, repo, tag string) error {
	z, e := zip.OpenReader(archive)
	if e != nil {
		return e
	}
	defer z.Close()
	invalid := errors.New("La estructura o el origen del ZIP no es válido.")
	if len(z.File) > 15000 {
		return invalid
	}
	target := filepath.Join(dir, folderName)
	if e = os.Mkdir(target, 0700); e != nil {
		return e
	}
	root, e := os.OpenRoot(target)
	if e != nil {
		return e
	}
	defer root.Close()
	budget := uint64(2 << 30)
	for _, item := range z.File {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if item.FileInfo().IsDir() {
			continue
		}
		rel, ok := strings.CutPrefix(item.Name, folderName+"/")
		if !ok || !allowedPath(rel) || !item.Mode().IsRegular() || item.UncompressedSize64 > budget {
			return invalid
		}
		budget -= item.UncompressedSize64
		path := filepath.FromSlash(rel)
		if e = root.MkdirAll(filepath.Dir(path), 0700); e != nil {
			return e
		}
		in, err := item.Open()
		if err != nil {
			return err
		}
		out, err := root.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			in.Close()
			return err
		}
		n, err := io.Copy(out, io.LimitReader(in, int64(item.UncompressedSize64)+1))
		in.Close()
		closeErr := out.Close()
		if err != nil || closeErr != nil || uint64(n) != item.UncompressedSize64 {
			return invalid
		}
	}
	for _, name := range []string{appExe, "motor/" + appExe, "motor/resources/app/main.js", "motor/resources/app/package.json", "motor/Cuatro Peso Hub_wer.dll", "codigo/ui/logo.ico", "LEEME.txt", "apps/melodia/app.json", "apps/pixora/app.json", "apps/subtoma/app.json", "apps/dialogos/app.json", "apps/melodia/bin/ffmpeg.exe", "apps/melodia/bin/yt-dlp.exe", "apps/melodia/bin/deno.exe", "apps/melodia/bin/ffprobe.exe"} {
		info, err := root.Stat(filepath.FromSlash(name))
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return invalid
		}
	}
	var release struct{ Version, Repository string }
	data, e := root.ReadFile("release.json")
	if e != nil || json.Unmarshal(data, &release) != nil || "v"+release.Version != tag || !strings.EqualFold(release.Repository, repo) {
		return invalid
	}
	return nil
}

// The old launcher finishes only after Electron has closed. A private copy
// waits for Windows to unlock it before exchanging the managed directories.
func (u *updater) shutdown(ok bool) error {
	u.Lock()
	if u.cancel != nil {
		u.cancel()
	}
	u.Unlock()
	u.pending.Wait()
	u.Lock()
	defer u.Unlock()
	if u.temp == "" {
		return nil
	}
	if !ok || u.view.Phase != "closing" {
		return os.RemoveAll(u.temp)
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	helper := filepath.Join(u.temp, "Actualizar Hub.exe")
	src, err := os.Open(self)
	if err != nil {
		return err
	}
	defer src.Close()
	f, err := os.OpenFile(helper, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0700)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, src)
	ce := f.Close()
	if err != nil {
		return err
	}
	if ce != nil {
		return ce
	}
	cmd := exec.Command(helper, "--aplicar-hub")
	cmd.Dir = u.root
	return cmd.Start()
}
func applyPending() error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	stage := filepath.Dir(self)
	root := filepath.Dir(stage)
	if filepath.Base(self) != "Actualizar Hub.exe" || !strings.HasPrefix(filepath.Base(stage), ".hub-") {
		return errors.New("Abre Cuatro Peso Hub desde su carpeta principal.")
	}
	if err = applyPlan(root, filepath.Base(stage), nil); err != nil {
		return fmt.Errorf("No se completó la actualización. Cierra otras instancias y vuelve a intentarlo. %w", err)
	}
	cmd := exec.Command(filepath.Join(root, appExe))
	cmd.Dir = root
	cmd.Env = append(os.Environ(), "CUATRO_PESO_CLEAN="+filepath.Base(stage))
	if err = cmd.Start(); err != nil {
		return fmt.Errorf("Actualización aplicada. Abre el Hub manualmente. %w", err)
	}
	return nil
}

// Delete only the old helper and its now-empty staging directories.
func cleanHelper(root string) {
	stage := os.Getenv("CUATRO_PESO_CLEAN")
	os.Unsetenv("CUATRO_PESO_CLEAN")
	if !strings.HasPrefix(stage, ".hub-") || filepath.Base(stage) != stage {
		return
	}
	dir := filepath.Join(root, stage)
	for i := 0; i < 40; i++ {
		err := os.Remove(filepath.Join(dir, "Actualizar Hub.exe"))
		if err == nil || os.IsNotExist(err) {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}

	os.Remove(dir)
}

// Move only the selected files. The temporary originals are kept just until
// the last rename succeeds, so a locked file cannot leave a partial update.
func applyPlan(dir, stage string, move func(string, string) error) (err error) {
	if !strings.HasPrefix(stage, ".hub-") || filepath.Base(stage) != stage {
		return badIndex
	}
	root, e := os.OpenRoot(dir)
	if e != nil {
		return e
	}
	defer root.Close()
	if move == nil {
		move = root.Rename
	}
	planPath := filepath.Join(stage, "plan.json")
	data, e := root.ReadFile(planPath)
	var plan changePlan
	if e != nil || json.Unmarshal(data, &plan) != nil || len(plan.Files) == 0 {
		return badIndex
	}
	pending := filepath.Join(stage, folderName)
	old := filepath.Join(stage, "temporal")
	if err = root.Mkdir(old, 0700); err != nil {
		return err
	}
	type operation struct{ from, to string }
	var done []operation
	defer func() {
		if err != nil {
			for i := len(done) - 1; i >= 0; i-- {
				op := done[i]
				if e := move(op.to, op.from); e != nil {
					err = errors.Join(err, fmt.Errorf("No se pudo revertir %s. Conserva la carpeta %s. %w", op.from, stage, e))
					return
				}
			}
		}
		for _, path := range []string{old, pending, planPath} {
			if e := root.RemoveAll(path); e != nil {
				err = errors.Join(err, e)
			}
		}
	}()
	place := func(from, to string) error {
		if e := root.MkdirAll(filepath.Dir(to), 0700); e != nil {
			return e
		}
		for i := 0; ; i++ {
			e := move(from, to)
			if e == nil {
				done = append(done, operation{from, to})
				return nil
			}
			if from != appExe || i >= 60 || os.IsNotExist(e) {
				return e
			}
			time.Sleep(150 * time.Millisecond)
		}
	}
	seen := map[string]bool{}
	for i, p := range append(plan.Files, plan.Delete...) {
		if !allowedPath(p.Path) || seen[strings.ToLower(p.Path)] {
			return badIndex
		}
		seen[strings.ToLower(p.Path)] = true
		dest := filepath.FromSlash(p.Path)
		src := filepath.Join(pending, dest)
		deleting := i >= len(plan.Files)
		if deleting {
			if !sameFile(root, p) {
				continue
			}
		} else {
			check := p
			check.Path = src
			if !sameFile(root, check) {
				return badIndex
			}
		}
		if info, e := root.Lstat(dest); e == nil {
			if !info.Mode().IsRegular() {
				return badIndex
			}
			if e = place(dest, filepath.Join(old, dest)); e != nil {
				return e
			}
		} else if !os.IsNotExist(e) {
			return e
		}
		if !deleting {
			if e := place(src, dest); e != nil {
				return e
			}
		}
	}
	return nil
}
