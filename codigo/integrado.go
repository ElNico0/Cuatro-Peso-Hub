package main

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const integratedDir = "Bot-Integrado"

func integrated(base string) string { return filepath.Join(base, integratedDir) }
func bundled(base string) string    { return filepath.Join(base, "codigo", "runtime", "node.exe") }
func (b *botPanel) paths(base string) (string, string) {
	own, node := botPaths(base)
	dir := integrated(base)
	if b.direct || len(b.unlocked(dir)) != 0 || botFile(dir, ".cp14.json") || botIssue(own, node) != "" {
		return dir, bundled(base)
	}
	return own, node
}

var tokenShape = regexp.MustCompile("^[a-zA-Z0-9._-]{30,300}$")

func directConfig(q exportRequest) ([]byte, error) {
	t := strings.TrimSpace(q.Token)
	if !tokenShape.MatchString(t) || strings.Contains(t, "PEGA_AQUI") {
		return nil, errors.New("Pega el token del bot, sin comillas ni el prefijo Bot.")
	}
	if q.Channel != "" && !snowflake.MatchString(q.Channel) {
		return nil, errors.New("El canal opcional debe ser un ID de Discord.")
	}
	return json.Marshal(hostConfig{t, q.Channel})
}

// Unpack only the runtime assets. Keep catalog, settings and user data separate.
func prepareIntegrated(base string) error {
	dir := integrated(base)
	if err := os.MkdirAll(dir, 0700); err != nil || !within(base, integratedDir) {
		return errors.New("Carpeta del bot no disponible")
	}
	out, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer out.Close()
	write := func(p string, src io.Reader) error {
		if e := out.MkdirAll(filepath.Dir(p), 0700); e != nil {
			return e
		}
		tmp := fmt.Sprintf("%s.%x.tmp", p, rand.Text()[:6])
		f, e := out.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return e
		}
		defer out.Remove(tmp)
		_, e = io.Copy(f, src)
		if ce := f.Close(); e == nil {
			e = ce
		}
		if e != nil {
			return e
		}
		return out.Rename(tmp, p)
	}
	file := filepath.Join(base, "codigo", "runtime", "discord.zip")
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	hash := fmt.Sprintf("%x", sha256.Sum256(raw))
	prev, _ := out.ReadFile(".runtime")
	if string(prev) != hash || !botFile(dir, "node_modules/@snazzah/davey-win32-x64-msvc/davey.win32-x64-msvc.node") || !botFile(dir, "node_modules/@discordjs/voice/package.json") || !botFile(dir, "node_modules/discord.js/package.json") || !botFile(dir, "cine/web/vendor.js") {
		code, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
		if err != nil {
			return err
		}
		var size uint64
		for _, item := range code.File {
			n := item.Name
			if !fs.ValidPath(n) || strings.ContainsAny(n, "\\:") || (!strings.HasPrefix(n, "node_modules/") && n != "cine/web/vendor.js") || !item.Mode().IsRegular() || item.UncompressedSize64 > 64<<20 {
				return errors.New("Recurso de Discord incorrecto")
			}
			size += item.UncompressedSize64
			if size > 128<<20 {
				return errors.New("Motor demasiado grande")
			}
			r, e := item.Open()
			if e != nil {
				return e
			}
			e = write(filepath.FromSlash(n), r)
			r.Close()
			if e != nil {
				return e
			}
		}
		if e := write(".runtime", strings.NewReader(hash)); e != nil {
			return e
		}
	}
	for name, source := range map[string]string{"index.js": "cliente-portatil.cjs", "cine/tunel.cjs": "tunel-portatil.cjs", "cine/servidor.cjs": "archivos/servidor.cjs"} {
		data, e := os.ReadFile(filepath.Join(base, "codigo", "cuatro-bot", "servidor", source))
		if e != nil {
			return e
		}
		if e = write(filepath.FromSlash(name), bytes.NewReader(data)); e != nil {
			return e
		}
	}
	for name, data := range map[string]string{"cine/config.local.json": `{"hosts":[]}`, ".cp-panel.json": `{"config":{"ai":false,"riot":false}}`} {
		if !botFile(dir, name) {
			if e := write(filepath.FromSlash(name), strings.NewReader(data)); e != nil {
				return e
			}
		}
	}
	yt := "node_modules/yt-dlp-exec/bin/yt-dlp.exe"
	if !botFile(dir, yt) {
		f, e := os.Open(filepath.Join(base, "apps", "melodia", "bin", "yt-dlp.exe"))
		if e != nil {
			return e
		}
		defer f.Close()
		if e = write(filepath.FromSlash(yt), f); e != nil {
			return e
		}
	}
	return nil
}
