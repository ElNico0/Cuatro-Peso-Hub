package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

const kitFile = "anfitrion.cp"
const kitHeader = "CuatroPeso/host/1"

var snowflake = regexp.MustCompile("^[0-9]{16,22}$")

type hostConfig struct {
	Token   string `json:"token"`
	Channel string `json:"channel"`
}
type exportRequest struct {
	Token, Password, Channel string
	Remember                 bool
}

func hostCipher(password string, salt []byte) (cipher.AEAD, error) {
	key, e := pbkdf2.Key(sha256.New, password, salt, 600000, 32)
	if e != nil {
		return nil, e
	}
	defer clear(key)
	block, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	return cipher.NewGCMWithRandomNonce(block)
}
func sealedHost(q exportRequest) ([]byte, error) {
	q.Token = strings.TrimSpace(q.Token)
	if len(q.Token) < 30 || len(q.Token) > 300 || strings.ContainsAny(q.Token, " \r\n\t") || strings.Contains(q.Token, "PEGA_AQUI") {
		return nil, errors.New("Escribe el token del bot de Discord en este equipo.")
	}
	if len([]rune(strings.TrimSpace(q.Password))) < 14 || q.Password == q.Token {
		return nil, errors.New("Usa una frase de al menos 14 caracteres distinta del token.")
	}
	if q.Channel != "" && !snowflake.MatchString(q.Channel) {
		return nil, errors.New("El canal de coordinación debe ser un ID numérico de Discord.")
	}
	value, _ := json.Marshal(hostConfig{q.Token, q.Channel})
	defer clear(value)
	salt := make([]byte, 16)
	if _, e := rand.Read(salt); e != nil {
		return nil, e
	}
	a, e := hostCipher(q.Password, salt)
	if e != nil {
		return nil, e
	}
	return append(salt, a.Seal(nil, nil, value, []byte(kitHeader))...), nil
}
func openHost(data []byte, password string) ([]byte, error) {
	invalid := errors.New("La frase no corresponde a esta copia o el paquete está dañado.")
	if len(data) < 44 || len(data) > 2048 {
		return nil, invalid
	}
	a, e := hostCipher(password, data[:16])
	if e != nil {
		return nil, invalid
	}
	v, e := a.Open(nil, nil, data[16:], []byte(kitHeader))
	if e != nil || !json.Valid(v) {
		return nil, invalid
	}
	return v, nil
}
func kitID(root string) (string, []byte) {
	if filepath.Base(root) == integratedDir {
		return fmt.Sprintf("direct-%x", sha256.Sum256([]byte(strings.ToLower(root)))), nil
	}
	raw, e := os.ReadFile(filepath.Join(root, kitFile))
	if e != nil || len(raw) > 2048 {
		return "", nil
	}
	return fmt.Sprintf("%x", sha256.Sum256(raw)), raw
}
func vault(id string) string {
	config, e := os.UserConfigDir()
	if e != nil || !filepath.IsAbs(config) || id == "" {
		return ""
	}
	return filepath.Join(config, "Cuatro Peso Hub", "Anfitriones", id+".bin")
}
func (b *botPanel) unlocked(root string) []byte {
	id, _ := kitID(root)
	if id == "" {
		return nil
	}
	if b.identity == id && len(b.activation) > 0 {
		return b.activation
	}
	if rememberSupported {
		val, e := os.ReadFile(vault(id))
		if e == nil && len(val) < 8192 {
			plain, e := protectHost(val, false)
			if e == nil && json.Valid(plain) {
				b.identity = id
				b.activation = plain
				return plain
			}
		}
	}
	return nil
}
func (b *botPanel) coordinated(root string) bool {
	var c hostConfig
	return json.Unmarshal(b.unlocked(root), &c) == nil && c.Channel != ""
}
func (b *botPanel) portableRequest(w http.ResponseWriter, r *http.Request, op, base string) {
	fail := func(s string) { http.Error(w, s, 409) }
	if !b.packing.TryLock() {
		fail("Espera a que termine la operación anterior.")
		return
	}
	defer b.packing.Unlock()
	var q exportRequest
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&q) != nil {
		fail("Solicitud no válida.")
		return
	}
	b.Lock()
	defer b.Unlock()
	root, _ := b.paths(base)
	if op == "token" {
		if _, e := directConfig(q); e != nil {
			fail(e.Error())
			return
		}
		if root != integrated(base) {
			if v, ok := localGroup(r.Context(), root, "status"); ok {
				if v.Phase != "idle" || v.Group {
					fail("Apaga el bot y el servicio de grupo antes de cambiar de modo.")
					return
				}
				if _, ok = localGroup(r.Context(), root, "lock-kit"); !ok {
					fail("Cierra el Hub anterior, espera 35 segundos y vuelve a intentarlo.")
					return
				}
				time.Sleep(250 * time.Millisecond)
			}
		}
		root = integrated(base)
	}
	if root == integrated(base) && op == "unlock" {
		fail("Usa Insertar token.")
		return
	}
	id, data := kitID(root)
	if id == "" {
		fail("No se encontró un paquete portátil.")
		return
	}
	file := vault(id)
	if op == "forget" {
		if v, ok := localGroup(r.Context(), root, "status"); ok {
			if v.Phase != "idle" {
				fail("Apaga el bot antes de bloquear el paquete.")
				return
			}
			if _, ok = localGroup(r.Context(), root, "lock-kit"); !ok {
				fail("Termina las tareas activas y vuelve a intentarlo.")
				return
			}
		}
		if file != "" {
			if e := os.Remove(file); e != nil && !os.IsNotExist(e) {
				fail("No se pudo quitar la activación guardada.")
				return
			}
		}
		clear(b.activation)
		b.activation = nil
		b.identity = ""
		b.direct = false
	} else {
		var plain []byte
		var e error
		if op == "token" {
			if _, ok := localGroup(r.Context(), root, "status"); ok {
				fail("Apaga el bot y pulsa Olvidar token antes de cambiarlo.")
				return
			}
			plain, e = directConfig(q)
		} else {
			plain, e = openHost(data, q.Password)
		}
		if e != nil {
			fail(e.Error())
			return
		}
		if q.Remember {
			encrypted, e := protectHost(plain, true)
			if !rememberSupported || file == "" || e != nil || os.MkdirAll(filepath.Dir(file), 0700) != nil || os.WriteFile(file, encrypted, 0600) != nil {
				fail("No se pudo guardar en este perfil de Windows. Prueba sin recordar.")
				return
			}
		}
		if op == "token" {
			b.direct = true
		}
		clear(b.activation)
		b.activation = plain
		b.identity = id
	}
	linkJSON(w, map[string]bool{"ok": true})
}

var moduleName = regexp.MustCompile(`^(?:@[A-Za-z0-9_.-]+/)?[A-Za-z0-9_][A-Za-z0-9_.-]*$`)

// Resolve only packages used by this client, including hoisted transitive dependencies.
func nodeFiles(root string) (map[string]string, error) {
	// Compare paths in the same form as within(). A Windows temp path can
	// contain an 8.3 alias while EvalSymlinks returns the full user name.
	absolute, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("Ruta del bot no válida: %w", err)
	}
	root, err = filepath.EvalSymlinks(absolute)
	if err != nil {
		return nil, fmt.Errorf("No se pudo resolver la carpeta del bot: %w", err)
	}

	files := map[string]string{}
	visited := map[string]bool{}
	var add func(string, string, bool) error
	add = func(parent, name string, optional bool) error {
		if !moduleName.MatchString(name) {
			return errors.New("Nombre de dependencia no válido.")
		}
		dir := ""
		for here := parent; ; here = filepath.Dir(here) {
			if filepath.Base(here) != "node_modules" {
				p := filepath.Join(here, "node_modules", filepath.FromSlash(name))
				if st, e := os.Stat(filepath.Join(p, "package.json")); e == nil && st.Mode().IsRegular() {
					dir = p
					break
				}
			}
			if here == root || filepath.Dir(here) == here {
				break
			}
		}
		if dir == "" {
			if optional {
				return nil
			}
			return fmt.Errorf("Falta %s en el bot de origen. Revisa su instalación.", name)
		}
		if visited[dir] {
			return nil
		}
		visited[dir] = true
		if len(visited) > 2000 {
			return errors.New("Hay demasiados paquetes en la instalación.")
		}
		var meta struct{ Dependencies, OptionalDependencies, PeerDependencies map[string]any }
		raw, err := os.ReadFile(filepath.Join(dir, "package.json"))
		if err != nil || json.Unmarshal(raw, &meta) != nil {
			return fmt.Errorf("No se pudo leer la dependencia %s.", name)
		}
		err = filepath.WalkDir(dir, func(p string, d fs.DirEntry, e error) error {
			if e != nil {
				return e
			}
			n := strings.ToLower(d.Name())
			if d.Type()&os.ModeSymlink != 0 {
				return fmt.Errorf("El paquete %s usa enlaces. Usa la instalación normal de npm.", name)
			}
			if d.IsDir() {
				if n == "node_modules" || strings.HasPrefix(n, ".") || n == "coverage" {
					return filepath.SkipDir
				}
				return nil
			}
			if !d.Type().IsRegular() || strings.HasPrefix(n, ".") || strings.HasSuffix(n, ".local.json") || n == "onedrive.conf" || n == "credentials.json" {
				return nil
			}
			switch strings.ToLower(filepath.Ext(n)) {
			case ".js", ".cjs", ".mjs", ".node", ".json", ".wasm", ".dll", ".txt", ".dat", ".bin", ".ts", ".md", ".pem", ".crt", ".css", ".html", ".proto", ".map", ".yml", ".yaml", ".xml", ".csv", ".mjs.map":
			default:
				if !strings.HasPrefix(n, "license") && !strings.HasPrefix(n, "copyright") && n != "notice" {
					return nil
				}
			}
			if strings.HasSuffix(n, ".pem") {
				return nil
			}
			rel, e := filepath.Rel(root, p)
			if e != nil || !filepath.IsLocal(rel) || !within(root, rel) {
				return errors.New("Ruta de dependencia no válida.")
			}
			files[filepath.ToSlash(rel)] = p
			return nil
		})
		if err != nil {
			return fmt.Errorf("No se pudo empaquetar %s: %w", name, err)
		}
		for k := range meta.Dependencies {
			_, opt := meta.OptionalDependencies[k]
			if e := add(dir, k, opt); e != nil {
				return e
			}
		}
		for _, m := range []map[string]any{meta.OptionalDependencies, meta.PeerDependencies} {
			for k := range m {
				if e := add(dir, k, true); e != nil {
					return e
				}
			}
		}
		return nil
	}
	for _, name := range []string{"discord.js", "@discordjs/voice", "yt-dlp-exec"} {
		if e := add(root, name, false); e != nil {
			return nil, e
		}
	}
	for _, name := range []string{"@discordjs/opus", "opusscript", "sodium-native", "sodium", "libsodium-wrappers", "tweetnacl", "@noble/ciphers", "@snazzah/davey", "@discordjs/dave"} {
		if e := add(root, name, true); e != nil {
			return nil, e
		}
	}
	return files, nil
}
func findTunnel(root string) string {
	dirs := []string{root, filepath.Join(root, "cine"), filepath.Join(root, "bin")}
	for _, k := range []string{"ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"} {
		dirs = append(dirs, filepath.Join(os.Getenv(k), "cloudflared"))
	}
	dirs = append(dirs, filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "WinGet", "Links"))
	dirs = append(dirs, filepath.SplitList(os.Getenv("PATH"))...)
	for _, dir := range dirs {
		if !filepath.IsAbs(dir) {
			continue
		}
		for _, name := range []string{"cloudflared.exe", "cloudflared-windows-amd64.exe"} {
			p := filepath.Join(dir, name)
			if st, e := os.Stat(p); e == nil && st.Mode().IsRegular() {
				return p
			}
		}
	}
	return ""
}
func checkPortable(root, node string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, node, "-e", `if(process.platform!=="win32"||process.arch!=="x64"||Number(process.versions.node.split('.')[0])<20)process.exit(1);const d=require("discord.js"),v=require("@discordjs/voice"),y=require("yt-dlp-exec");if(!d.Client||!v.createAudioPlayer||!y.exec)process.exit(1)`)
	cmd.Dir = root
	background(cmd)
	if cmd.Run() != nil {
		return errors.New("Se necesita Node.js x64 para Windows con discord.js, @discordjs/voice y yt-dlp-exec operativos.")
	}
	return nil
}
func exportHost(base, root, node string, sealed []byte) (string, bool, error) {
	if e := checkPortable(root, node); e != nil {
		return "", false, e
	}
	return buildHost(base, root, node, sealed)
}
func buildHost(base, root, node string, sealed []byte) (string, bool, error) {
	files, e := nodeFiles(root)
	if e != nil {
		return "", false, e
	}
	var cin struct {
		Hosts []string `json:"hosts"`
	}
	config, e := os.ReadFile(filepath.Join(root, "cine", "config.local.json"))
	if e != nil || json.Unmarshal(bytes.TrimPrefix(config, []byte{239, 187, 191}), &cin) != nil || len(cin.Hosts) == 0 {
		return "", false, errors.New("Revisa los anfitriones de Cinema.")
	}
	for _, id := range cin.Hosts {
		if !snowflake.MatchString(id) {
			return "", false, errors.New("Hay un ID de anfitrión no válido.")
		}
	}
	config, _ = json.Marshal(cin)
	server := filepath.Join(base, "codigo", "cuatro-bot", "servidor")
	files["node.exe"] = node
	files["index.js"] = filepath.Join(server, "cliente-portatil.cjs")
	files["cine/servidor.cjs"] = filepath.Join(server, "archivos", "servidor.cjs")
	files["cine/tunel.cjs"] = filepath.Join(server, "tunel-portatil.cjs")
	files["cine/web/vendor.js"] = filepath.Join(root, "cine", "web", "vendor.js")
	files["node_modules/yt-dlp-exec/bin/yt-dlp.exe"] = filepath.Join(base, "apps", "melodia", "bin", "yt-dlp.exe")
	for _, n := range []string{"LICENSE", "LICENSE.txt", "LICENSE.rtf"} {
		p := filepath.Join(filepath.Dir(node), n)
		if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() {
			files["node-"+n] = p
			break
		}
	}
	tunnel := findTunnel(root)
	if tunnel != "" {
		files["cloudflared.exe"] = tunnel
	}
	name, e := packageHub(base, "", func(z *zip.Writer) error {
		prefix := folderName + "/Bot-Privado/"
		generated := map[string][]byte{kitFile: sealed, "cine/config.local.json": config, ".cp-panel.json": []byte(`{"config":{"ai":false,"riot":false}}`)}
		var prefs struct {
			Config struct {
				Prefix string `json:"prefix"`
			} `json:"config"`
		}
		if raw, er := os.ReadFile(filepath.Join(root, ".cp-panel.json")); er == nil && json.Unmarshal(raw, &prefs) == nil && regexp.MustCompile(`^[!#$%&*+?.~_-]{1,4}$`).MatchString(prefs.Config.Prefix) {
			generated[".cp-panel.json"], _ = json.Marshal(map[string]any{"config": map[string]any{"prefix": prefs.Config.Prefix, "ai": false, "riot": false}})
		}
		for n, v := range generated {
			w, err := z.Create(prefix + n)
			if err != nil {
				return err
			}
			if _, err = w.Write(v); err != nil {
				return err
			}
		}
		keys := make([]string, 0, len(files))
		for n := range files {
			keys = append(keys, n)
		}
		sort.Strings(keys)
		for _, n := range keys {
			f, err := os.Open(files[n])
			if err != nil {
				return errors.New("No se pudo abrir un componente portátil.")
			}
			w, err := z.Create(prefix + n)
			if err == nil {
				_, err = io.Copy(w, f)
			}
			f.Close()
			if err != nil {
				return errors.New("Revisa el espacio disponible para el ZIP portátil.")
			}
		}
		return nil
	})
	if e != nil {
		return "", false, errors.New("No se pudo generar el ZIP. Verifica los archivos del Hub y el espacio en disco.")
	}
	return name, tunnel != "", nil
}
