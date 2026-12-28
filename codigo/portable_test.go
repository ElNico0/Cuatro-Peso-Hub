package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHostSeal(t *testing.T) {
	q := exportRequest{Token: strings.Repeat("X", 45), Password: "frase artificial de pruebas", Channel: "123456789012345678"}
	v, e := sealedHost(q)
	if e != nil || bytes.Contains(v, []byte(q.Token)) {
		t.Fatal(e)
	}
	if _, e := openHost(v, q.Password+"?"); e == nil {
		t.Fatal("accepted wrong phrase")
	}
	b, e := openHost(v, q.Password)
	var h hostConfig
	if e != nil || json.Unmarshal(b, &h) != nil || h.Token != q.Token || h.Channel != q.Channel {
		t.Fatal("round trip")
	}
	v[len(v)-1] ^= 1
	if _, e := openHost(v, q.Password); e == nil {
		t.Fatal("accepted modified package")
	}
}
func TestPortableScope(t *testing.T) {
	base := t.TempDir()
	inventory := map[string]string{}
	for _, n := range []string{appExe, "motor/" + appExe, "codigo/cuatro-bot/panel.js", "codigo/cuatro-bot/servidor/cliente-portatil.cjs", "codigo/cuatro-bot/servidor/tunel-portatil.cjs", "codigo/cuatro-bot/servidor/archivos/servidor.cjs", "apps/melodia/bin/yt-dlp.exe", "apps/melodia/bin/ffmpeg.exe"} {
		writeTest(t, base, n, []byte("public"))
		inventory[n] = fmt.Sprintf("%x", sha256.Sum256([]byte("public")))
	}
	doc, _ := json.Marshal(map[string]any{"version": hubVersion, "repository": hubRepository, "inventory": inventory})
	writeTest(t, base, "release.json", doc)
	root := filepath.Join(base, "Bot-Privado")
	for _, f := range []string{"index.js", ".env", "ia/gemini.js", "riot/config.js", "cine/onedrive.conf", "cine/catalogo/clip.ts", ".cp14.json", "node_modules/discord.js/.env", "node_modules/discord.js/node_modules/unrelated/index.js", "node_modules/unrelated/index.js"} {
		writeTest(t, root, f, []byte("OWNER_ONLY"))
	}
	for _, f := range []string{"node.exe", "cine/web/vendor.js", "cloudflared.exe"} {
		writeTest(t, root, f, []byte("runtime"))
	}
	writeTest(t, root, "cine/config.local.json", []byte(`{"hosts":["123456789012345678"],"url":"OWNER_ONLY","api":"OWNER_ONLY"}`))
	for _, m := range []string{"discord.js", "@discordjs/voice", "yt-dlp-exec", "foo", "discord.js/node_modules/nested"} {
		meta := "{}"
		if m == "discord.js" {
			meta = `{"dependencies":{"nested":"1","foo":"1"}}`
		}
		writeTest(t, root, "node_modules/"+m+"/package.json", []byte(meta))
		writeTest(t, root, "node_modules/"+m+"/index.js", []byte("library"))
	}
	name, tunnel, e := buildHost(base, root, filepath.Join(root, "node.exe"), []byte("TEST-ENVELOPE"))
	if e != nil || !tunnel {
		t.Fatal(e)
	}
	z, e := zip.OpenReader(filepath.Join(base, name))
	if e != nil {
		t.Fatal(e)
	}
	defer z.Close()
	seen := map[string]bool{}
	for _, f := range z.File {
		r, e := f.Open()
		if e != nil {
			t.Fatal(e)
		}
		b, e := io.ReadAll(r)
		r.Close()
		if e != nil || bytes.Contains(b, []byte("OWNER_ONLY")) || f.Name == folderName+"/grupo.json" {
			t.Fatal("unexpected private input or address", f.Name)
		}
		seen[strings.TrimPrefix(f.Name, folderName+"/Bot-Privado/")] = true
	}
	for _, n := range []string{"index.js", "cloudflared.exe", "node.exe", "node_modules/discord.js/node_modules/nested/index.js", "node_modules/foo/index.js", "node_modules/yt-dlp-exec/bin/yt-dlp.exe", "cine/web/vendor.js", kitFile} {
		if !seen[n] {
			t.Fatal(n)
		}
	}
	if os.Remove(filepath.Join(root, "node_modules/foo/package.json")) != nil {
		t.Fatal("fixture")
	}
	if _, e := nodeFiles(root); e == nil {
		t.Fatal("missing dependency")
	}
}

// An alias above the bot root must not be mistaken for a dependency
// redirecting the walk outside the bot. Exercise both cases.
func TestPortableRootAlias(t *testing.T) {
	base := t.TempDir()
	parent := filepath.Join(base, "Perfil con espacios")
	root := filepath.Join(parent, "Bot-Privado")
	for _, name := range []string{"discord.js", "@discordjs/voice", "yt-dlp-exec"} {
		writeTest(t, root, "node_modules/"+name+"/package.json", []byte("{}"))
		writeTest(t, root, "node_modules/"+name+"/index.js", []byte("test"))
	}
	alias := filepath.Join(base, "PERFIL~1")
	if err := os.Symlink(parent, alias); err != nil {
		t.Skipf("El sistema no permite crear el alias de prueba: %v", err)
	}
	via := filepath.Join(alias, "Bot-Privado")
	files, err := nodeFiles(via)
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 6 || files["node_modules/discord.js/index.js"] == "" || files["node_modules/@discordjs/voice/index.js"] == "" {
		t.Fatalf("Dependencias incompletas: %v", files)
	}
	outside := filepath.Join(base, "externo")
	writeTest(t, outside, "package.json", []byte("{}"))
	writeTest(t, outside, "index.js", []byte("OWNER_ONLY"))
	if err = os.Symlink(outside, filepath.Join(root, "node_modules", "opusscript")); err != nil {
		t.Fatal(err)
	}
	if _, err = nodeFiles(via); err == nil {
		t.Fatal("Se aceptó una dependencia externa")
	}
}
