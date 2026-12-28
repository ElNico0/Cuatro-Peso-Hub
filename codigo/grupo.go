package main

import (
	"archive/zip"
	"compress/flate"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Positive list from the installed build, never a recursive copy of the user's directory.
func packageGroup(base, addr string) (string, error) {
	return packageHub(base, addr, nil)
}
func packageHub(base, addr string, extra func(*zip.Writer) error) (string, error) {
	root, e := os.OpenRoot(base)
	if e != nil {
		return "", e
	}
	defer root.Close()
	manifest, e := root.ReadFile("release.json")
	if e != nil {
		return "", e
	}
	var doc struct {
		Version, Repository string
		Inventory           map[string]string
	}
	bad := errors.New("La instalación cambió. Extrae el ZIP completo y vuelve a intentarlo.")
	if json.Unmarshal(manifest, &doc) != nil || doc.Version != hubVersion || doc.Repository != hubRepository || doc.Inventory[appExe] == "" || doc.Inventory["codigo/cuatro-bot/panel.js"] == "" || doc.Inventory["motor/"+appExe] == "" || (extra == nil && !groupPattern.MatchString(addr)) {
		return "", bad
	}
	files := make([]string, 0, len(doc.Inventory))
	for path, digest := range doc.Inventory {
		lower := strings.ToLower(path)
		if !allowedPath(path) || path == "release.json" || len(digest) != 64 || strings.Contains(lower, ".local.json") || strings.Contains(lower, ".env/") || strings.HasSuffix(lower, "/.env") || strings.HasSuffix(lower, "/onedrive.conf") || (strings.HasSuffix(lower, "/index.js") && path != "codigo/pixora-src/fflate/umd/index.js") {
			return "", bad
		}
		files = append(files, path)
	}
	sort.Strings(files)
	prefix := "Cuatro-Peso-Hub-Amigos-v"
	if extra != nil {
		prefix = "Cuatro-Peso-Anfitrion-PRIVADO-v"
	}
	name := prefix + hubVersion + "-" + time.Now().Format("20060102-150405") + ".zip"
	f, e := root.OpenFile(name+".partial", os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return "", e
	}
	defer func() { f.Close(); root.Remove(name + ".partial") }()
	z := zip.NewWriter(f)
	z.RegisterCompressor(zip.Deflate, func(out io.Writer) (io.WriteCloser, error) { return flate.NewWriter(out, flate.BestSpeed) })
	for _, path := range files {
		file, err := root.Open(filepath.FromSlash(path))
		if err != nil {
			return "", bad
		}
		st, err := file.Stat()
		if err != nil || !st.Mode().IsRegular() {
			file.Close()
			return "", bad
		}
		w, err := z.Create(folderName + "/" + path)
		if err != nil {
			file.Close()
			return "", err
		}
		h := sha256.New()
		_, err = io.Copy(io.MultiWriter(w, h), file)
		file.Close()
		if err != nil || fmt.Sprintf("%x", h.Sum(nil)) != doc.Inventory[path] {
			return "", bad
		}
	}
	extraFiles := map[string][]byte{"release.json": manifest}
	if extra == nil {
		extraFiles["grupo.json"], _ = json.Marshal(map[string]string{"url": addr})
	} else if e := extra(z); e != nil {
		return "", e
	}
	for path, data := range extraFiles {
		w, err := z.Create(folderName + "/" + path)
		if err != nil {
			return "", err
		}
		if _, err = w.Write(data); err != nil {
			return "", err
		}
	}
	if e = z.Close(); e != nil {
		return "", e
	}
	if e = f.Close(); e != nil {
		return "", e
	}
	if _, e = root.Stat(name); !os.IsNotExist(e) {
		return "", bad
	}
	if e = root.Rename(name+".partial", name); e != nil {
		return "", e
	}
	return name, nil
}
