package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestGroupPackage(t *testing.T) {
	base := t.TempDir()
	inventory := map[string]string{}
	for _, name := range []string{appExe, "codigo/cuatro-bot/panel.js", "motor/" + appExe, "codigo/pixora-src/fflate/umd/index.js"} {
		writeTest(t, base, name, []byte("public"))
		inventory[name] = fmt.Sprintf("%x", sha256.Sum256([]byte("public")))
	}
	data, _ := json.Marshal(map[string]any{"version": hubVersion, "repository": hubRepository, "inventory": inventory})
	writeTest(t, base, "release.json", data)
	for _, name := range []string{"Bot-Privado/index.js", "cine/config.local.json", "cuenta.env", "grupo-auto.json", "perfil.json", "cine/catalogo/movie.ts"} {
		writeTest(t, base, name, []byte("private"))
	}
	addr := "https://grupo.example"
	name, e := packageGroup(base, addr)
	if e != nil {
		t.Fatal(e)
	}
	z, e := zip.OpenReader(filepath.Join(base, name))
	if e != nil {
		t.Fatal(e)
	}
	if len(z.File) != len(inventory)+2 {
		t.Fatal(len(z.File))
	}
	for _, f := range z.File {
		short := f.Name[len(folderName)+1:]
		if short != "release.json" && short != "grupo.json" && inventory[short] == "" {
			t.Fatal(short)
		}
	}
	z.Close()
	if e = os.WriteFile(filepath.Join(base, appExe), []byte("modified"), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e = packageGroup(base, addr); e == nil {
		t.Fatal("build with changed executable")
	}
}
func TestFullFriendsZIP(t *testing.T) {
	base := os.Getenv("CP_TEST_DISTRIBUTION")
	if base == "" {
		t.Skip("requires test release directory")
	}
	name, e := packageGroup(base, "https://grupo.example")
	if e != nil {
		t.Fatal(e)
	}
	t.Log(name)
}
