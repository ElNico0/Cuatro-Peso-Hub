package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

type botStatus struct {
	Phase, Cinema, Message                                        string
	Group, Ready, Admin                                           bool
	Direct, Portable, Locked, CanExport, CanRemember, Coordinated bool
	URL, Prefix                                                   string
	Details                                                       json.RawMessage `json:",omitempty"`
}
type botPanel struct {
	packing sync.Mutex
	sync.Mutex
	closed, direct bool
	activation     []byte
	identity       string
}

func botFile(root, name string) bool {
	if root == "" || !within(root, name) {
		return false
	}
	st, e := os.Stat(filepath.Join(root, name))
	return e == nil && st.Mode().IsRegular()
}
func botPaths(base string) (string, string) {
	home, _ := os.UserHomeDir()
	root := filepath.Join(base, "Bot-Privado")
	if !botFile(root, "index.js") {
		if !filepath.IsAbs(home) {
			return "", ""
		}
		root = filepath.Join(home, "Documents", "Cuatro Peso Bot")
	}
	if botFile(root, "node.exe") {
		return root, filepath.Join(root, "node.exe")
	}
	pf := os.Getenv("ProgramFiles")
	if filepath.IsAbs(pf) && botFile(pf, "nodejs/node.exe") {
		return root, filepath.Join(pf, "nodejs", "node.exe")
	}
	return root, ""
}
func botIssue(root, node string) string {
	if !botFile(root, "index.js") {
		return "Falta la dirección del grupo o el bot privado en este equipo."
	}
	if node == "" {
		return "Falta Node.js en el equipo que ejecuta el bot."
	}
	for _, file := range []string{"cine/servidor.cjs", "cine/config.local.json", "cine/web/vendor.js"} {
		if !botFile(root, file) {
			return "Falta " + file + " en el bot local. Revisa la instalación de Cinema."
		}
	}
	return ""
}

var groupPattern = regexp.MustCompile(`^https://[A-Za-z0-9.-]+$`)

func groupAddress(base string) (string, error) {
	for _, file := range []string{"grupo-auto.json", "grupo.json", "codigo/cuatro-bot/grupo.json"} {
		data, e := os.ReadFile(filepath.Join(base, file))
		if os.IsNotExist(e) {
			continue
		}
		var config struct{ URL string }
		bad := errors.New("Revisa grupo.json. Se admite una dirección HTTPS sin rutas ni claves.")
		if e != nil || len(data) > 1024 || json.Unmarshal(data, &config) != nil {
			return "", bad
		}
		addr := strings.TrimSuffix(strings.TrimSpace(config.URL), "/")
		if addr == "" {
			return "", nil
		}
		u, e := url.Parse(addr)
		if !groupPattern.MatchString(addr) || e != nil || u.Host == "" || !strings.Contains(u.Host, ".") {
			return "", bad
		}
		return addr, nil
	}
	return "", nil
}

var groupHTTP = &http.Client{Timeout: 9 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func groupCommand(ctx context.Context, client *http.Client, addr, op string) (botStatus, error) {
	v := botStatus{Group: true}
	switch op {
	case "status", "start", "cinema":
	default:
		return v, errors.New("Acción desconocida.")
	}
	req, e := http.NewRequestWithContext(ctx, "POST", addr+"/cp/"+op, nil)
	if e != nil {
		return v, errors.New("Dirección inválida.")
	}
	req.Header.Set("X-Cuatro-Peso", "13")
	res, e := client.Do(req)
	offline := errors.New("El servicio del grupo no responde. Comprueba que siga activo y que la dirección sea la actual.")
	if e != nil {
		return v, offline
	}
	defer res.Body.Close()
	if res.StatusCode == 429 {
		return v, errors.New("Espera unos segundos antes de volver a encenderlo.")
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&v) != nil || !v.Group || v.Phase == "" || v.Cinema == "" {
		return v, offline
	}
	v.Ready = true
	v.Admin = false
	v.Details = nil
	v.URL = addr
	return v, nil
}
func localGroup(ctx context.Context, root, op string) (botStatus, bool) {
	var v botStatus
	if !botFile(root, ".cp14.json") {
		return v, false
	}
	raw, err := os.ReadFile(filepath.Join(root, ".cp14.json"))
	var cfg struct {
		Key  string
		Port int
	}
	if err != nil || len(raw) > 512 || json.Unmarshal(raw, &cfg) != nil || len(cfg.Key) != 64 || cfg.Port < 1024 || cfg.Port > 65535 {
		return v, false
	}
	req, err := http.NewRequestWithContext(ctx, "POST", "http://127.0.0.1:"+strconv.Itoa(cfg.Port)+"/", strings.NewReader(op))
	if err != nil {
		return v, false
	}
	req.Header.Set("X-Local-Key", cfg.Key)
	res, err := groupHTTP.Do(req)
	if err != nil {
		return v, false
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&v) != nil || !v.Admin {
		return botStatus{}, false
	}
	return v, true
}

// The local service owns the Discord session. Closing a panel only detaches its UI.
func (b *botPanel) shutdown() {
	b.Lock()
	b.closed = true
	clear(b.activation)
	b.activation = nil
	b.Unlock()
}
func (b *botPanel) command(ctx context.Context, base, op string) (result botStatus, issueErr error) {
	if op == "close" {
		return botStatus{}, nil
	}
	b.Lock()
	defer b.Unlock()
	if b.closed {
		return botStatus{}, errors.New("Cerrando el Hub.")
	}
	root, node := b.paths(base)
	direct := root == integrated(base)
	kit := direct || botFile(root, kitFile)
	defer func() {
		result.Direct = direct && !result.Group
		result.Portable = kit && !result.Group
		result.CanExport = !kit && botIssue(root, node) == ""
		result.CanRemember = rememberSupported
		if kit {
			result.Coordinated = b.coordinated(root)
		}
	}()
	if v, ok := localGroup(ctx, root, op); ok {
		return v, nil
	}
	var addr string
	var err error
	var unlock []byte
	if !kit || (direct && len(b.unlocked(root)) == 0) {
		addr, err = groupAddress(base)
	}
	if kit && addr == "" {
		unlock = b.unlocked(root)
		if len(unlock) == 0 {
			if direct {
				return botStatus{Locked: true, Phase: "idle", Cinema: "idle", Message: "Inserta el token del bot de Discord para encenderlo en este equipo."}, nil
			}
			return botStatus{Locked: true, Phase: "idle", Cinema: "idle", Message: "Desbloquea este paquete para alojar el bot desde tu PC."}, nil
		}
	}
	if err != nil {
		return botStatus{}, err
	}
	if addr != "" {
		return groupCommand(ctx, groupHTTP, addr, op)
	}
	if direct {
		if e := prepareIntegrated(base); e != nil {
			return botStatus{}, errors.New("No se pudo preparar el bot. Extrae el Hub completo en una carpeta corta con permisos de escritura.")
		}
	}
	if issue := botIssue(root, node); issue != "" {
		if op == "status" {
			return botStatus{Phase: "idle", Cinema: "idle", Message: issue}, nil
		}
		return botStatus{}, errors.New(issue)
	}
	cmd := exec.Command(node, filepath.Join(base, "codigo", "cuatro-bot", "servidor", "gestion.cjs"), "--panel")
	cmd.Dir = root
	if direct {
		cmd.Args = append(cmd.Args, "--integrado")
		cmd.Env = []string{}
		for _, env := range os.Environ() {
			key, _, _ := strings.Cut(env, "=")
			switch strings.ToUpper(key) {
			case "NODE_OPTIONS", "NODE_PATH", "NODE_DEBUG", "NODE_INSPECT_RESUME_ON_START", "NODE_EXTRA_CA_CERTS", "NODE_TLS_REJECT_UNAUTHORIZED", "ELECTRON_RUN_AS_NODE":
				continue
			}
			cmd.Env = append(cmd.Env, env)
		}
	}
	if kit {
		cmd.Stdin = bytes.NewReader(unlock)
	}
	background(cmd)
	if err = cmd.Start(); err != nil {
		return botStatus{}, errors.New("No se pudo iniciar el gestor de Discord.")
	}
	go func() { _ = cmd.Wait() }()
	for i := 0; i < 75; i++ {
		select {
		case <-ctx.Done():
			return botStatus{}, ctx.Err()
		case <-time.After(80 * time.Millisecond):
		}
		if v, ok := localGroup(ctx, root, op); ok {
			return v, nil
		}
	}
	return botStatus{}, errors.New("El gestor no respondió. Revisa Node.js y comprueba que no haya otro servicio de Cuatro Peso en el puerto local 3818.")
}
func (b *botPanel) handle(w http.ResponseWriter, r *http.Request, op, host, base string) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == "GET" {
		typ, ok := map[string]string{"": "text/html", "panel.css": "text/css", "panel.js": "text/javascript", "inter.woff2": "font/woff2"}[op]
		if !ok {
			http.NotFound(w, r)
			return
		}
		file := "cuatro-bot/" + op
		if op == "" {
			file += "index.html"
		} else if op == "inter.woff2" {
			file = "ui/inter.woff2"
		}
		w.Header().Set("Content-Type", typ)
		w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'; object-src 'none'")
		data, _ := assets.ReadFile(file)
		w.Write(data)
		return
	}
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host || op == "" || r.Header.Get("X-Hub-Bot") != op {
		http.Error(w, "Solicitud no válida", 403)
		return
	}
	if op == "token" || op == "unlock" || op == "forget" {
		b.portableRequest(w, r, op, base)
		return
	}
	if op == "pack" {
		if !b.packing.TryLock() {
			http.Error(w, "Ya se está creando una copia.", 409)
			return
		}
		defer b.packing.Unlock()
		addr, e := groupAddress(base)
		if addr == "" || e != nil {
			http.Error(w, "Primero inicia el servicio del grupo.", 409)
			return
		}
		file, e := packageGroup(base, addr)
		if e != nil {
			http.Error(w, "No se pudo crear el ZIP. Comprueba que el Hub esté completo y haya espacio disponible.", 409)
			return
		}
		linkJSON(w, map[string]string{"file": file})
		return
	}
	switch op {
	case "status", "close", "start", "cinema", "cinema-off", "stop", "restart":
	case "player", "config", "prepare", "cancel", "yt", "hosts", "drive":
		var data map[string]any
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&data) != nil || data == nil {
			http.Error(w, "Solicitud inválida", 400)
			return
		}
		delete(data, "file")
		data["op"] = op
		if op == "prepare" {
			file, e := chooseVideo()
			if e != nil {
				http.Error(w, e.Error(), 409)
				return
			}
			if file == "" {
				linkJSON(w, map[string]bool{"cancelled": true})
				return
			}
			data["file"] = file
		}
		raw, _ := json.Marshal(data)
		op = string(raw)
	default:
		http.NotFound(w, r)
		return
	}
	v, e := b.command(r.Context(), base, op)
	if e != nil {
		http.Error(w, e.Error(), 409)
		return
	}
	linkJSON(w, v)
}
