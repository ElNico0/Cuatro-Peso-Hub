package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

type Manifest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Category    string `json:"category"`
	Entry       string `json:"entry"`
	Version     string `json:"version"`
	Icon        string `json:"icon"`
}
type App struct {
	Manifest
	ID                 string
	External, Internal bool
	Ready              bool
	Cover, Banner      string
	path               string
}
type Preferences struct {
	Start, Accent, Layout string
	Reduce                bool
}
type Profile struct {
	Prefs     Preferences
	Favorites map[string]bool
	Recent    map[string]int64
	Links     map[string]Manifest
	Versions  map[string]string
}
type State struct {
	Profile
	Apps              []App
	Warnings, Changes []string
}
type Hub struct {
	link bridge
	bot  botPanel
	State
	dir, profile string
	updates      *updater
	ai, vocal    *aiManager
	art          map[string]string
}

var slug = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")
var invalid = errors.New("Selecciona un archivo local .exe, .html o .htm que exista")

func validPath(path string) bool {
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) || strings.HasPrefix(path, "//") || strings.ContainsAny(path[len(filepath.VolumeName(path)):], "\x00:\r\n") {
		return false
	}
	switch strings.ToLower(filepath.Ext(path)) {
	case ".html", ".htm", ".exe":
	default:
		return false
	}
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

// Los paquetes sólo pueden apuntar a archivos dentro de su propia carpeta.
func within(dir, name string) bool {
	if !filepath.IsLocal(name) || strings.ContainsAny(name, ":\x00") {
		return false
	}
	path, err := filepath.EvalSymlinks(filepath.Join(dir, name))
	if err != nil {
		return false
	}
	dest, err := filepath.Rel(dir, path)
	return err == nil && filepath.IsLocal(dest)
}
func (h *Hub) readApp(id string) (App, error) {
	a := App{ID: id}
	dir := filepath.Join(h.dir, "apps", id)
	if id == "cinema" || id == "cuatro-bot" || id == "remova" || id == "vocalia" || id == "enlace" {
		dir = filepath.Join(h.dir, "codigo", id)
	}
	if !slug.MatchString(id) || !within(dir, "app.json") {
		return a, errors.New("revisa el nombre de la carpeta o app.json")
	}
	b, err := os.ReadFile(filepath.Join(dir, "app.json"))
	if err != nil || json.Unmarshal(b, &a.Manifest) != nil || strings.TrimSpace(a.Name) == "" {
		return a, errors.New("app.json no es válido")
	}
	if builtin(id) {
		a.Internal = true
		a.Entry = "hub:" + id
	} else {
		if !within(dir, a.Entry) {
			return a, invalid
		}
		a.path = filepath.Join(dir, a.Entry)
		if !validPath(a.path) {
			return a, invalid
		}
	}
	a.Ready = true
	if a.Category == "" {
		a.Category = "Aplicaciones"
	}
	if a.Version == "" {
		a.Version = "1.0"
	}
	for _, kind := range []string{"cover", "banner"} {
		for _, ext := range []string{".webp", ".jpg", ".png"} {
			name := kind + ext
			if !within(dir, name) {
				continue
			}
			path := filepath.Join(dir, name)
			if inf, e := os.Stat(path); e != nil || !inf.Mode().IsRegular() || inf.Size() > 12<<20 {
				continue
			}
			key := "art/" + id + "/" + name
			h.art[key] = path
			if kind == "cover" {
				a.Cover = key
			} else {
				a.Banner = key
			}
			break
		}
	}
	if a.Banner == "" {
		a.Banner = a.Cover
	}
	return a, nil
}
func priority(id string) string {
	switch id {
	case "melodia":
		return "0"
	case "pixora":
		return "1"
	case "dialogos":
		return "2"
	case "cuatro-bot":
		return "7"
	case "enlace":
		return "6"
	case "vocalia":
		return "5"
	case "remova":
		return "4"
	}
	return "3"
}
func (h *Hub) scan() error {
	folders, err := os.ReadDir(filepath.Join(h.dir, "apps"))
	if err != nil {
		return errors.New("Falta la carpeta apps. Extrae todo el ZIP antes de iniciar el Hub")
	}
	h.Apps = []App{}
	h.Warnings = nil
	h.Changes = nil
	h.art = make(map[string]string)
	versions := map[string]string{}
	ids := []string{}
	for _, f := range folders {
		if !f.IsDir() || strings.HasPrefix(f.Name(), ".") {
			continue
		}
		if f.Name() != "cinema" && f.Name() != "cuatro-bot" && f.Name() != "remova" && f.Name() != "vocalia" && f.Name() != "enlace" {
			ids = append(ids, f.Name())
		}
	}
	if _, err := os.Stat(filepath.Join(h.dir, "codigo", "remova", "app.json")); err == nil {
		ids = append(ids, "remova")
	}
	if _, err := os.Stat(filepath.Join(h.dir, "codigo", "vocalia", "app.json")); err == nil {
		ids = append(ids, "vocalia")
	}
	if _, err := os.Stat(filepath.Join(h.dir, "codigo", "enlace", "app.json")); err == nil {
		ids = append(ids, "enlace")
	}
	if _, err := os.Stat(filepath.Join(h.dir, "codigo", "cuatro-bot", "app.json")); err == nil {
		ids = append(ids, "cuatro-bot")
	}
	// Cinema moved into the Bot panel in 1.0.15. Keep existing shortcuts.
	if h.Favorites["cinema"] {
		h.Favorites["cuatro-bot"] = true
	}
	if h.Recent["cinema"] > h.Recent["cuatro-bot"] {
		h.Recent["cuatro-bot"] = h.Recent["cinema"]
	}
	delete(h.Favorites, "cinema")
	delete(h.Recent, "cinema")
	for _, id := range ids {
		a, err := h.readApp(id)
		if err != nil {
			h.Warnings = append(h.Warnings, id+" · "+err.Error())
			continue
		}
		h.Apps = append(h.Apps, a)
		if old, ok := h.Versions[a.ID]; ok && old != a.Version {
			h.Changes = append(h.Changes, fmt.Sprintf("%s · %s → %s", a.Name, old, a.Version))
		} else if !ok && h.Versions != nil {
			h.Changes = append(h.Changes, a.Name+" · Nueva aplicación")
		}
		versions[a.ID] = a.Version
	}
	h.Versions = versions
	for id, m := range h.Links {
		h.Apps = append(h.Apps, App{Manifest: m, ID: id, Ready: validPath(m.Entry), External: true, path: m.Entry})
	}
	slices.SortFunc(h.Apps, func(a, b App) int {
		return strings.Compare(priority(a.ID)+strings.ToLower(a.Name)+a.ID, priority(b.ID)+strings.ToLower(b.Name)+b.ID)
	})
	return nil
}
func (h *Hub) save() error {
	b, e := json.MarshalIndent(h.Profile, "", "  ")
	if e != nil {
		return e
	}
	file, e := os.CreateTemp(filepath.Dir(h.profile), "perfil-*")
	if e != nil {
		return e
	}
	defer os.Remove(file.Name())
	_, e = file.Write(b)
	err := file.Close()
	if e != nil {
		return e
	}
	if err != nil {
		return err
	}
	return os.Rename(file.Name(), h.profile)
}
func newHub(dir, user string) (*Hub, error) {
	root, e := filepath.EvalSymlinks(dir)
	if e != nil {
		return nil, e
	}
	if e = os.MkdirAll(user, 0700); e != nil {
		return nil, e
	}
	h := &Hub{dir: root, profile: filepath.Join(user, "perfil.json")}
	h.updates = newUpdater(root, h.profile)
	h.ai = newAI(filepath.Join(user, "Remova"), "remova")
	h.vocal = newAI(filepath.Join(user, "Vocalia"), "vocalia")
	h.Prefs = Preferences{Start: "home", Accent: "violet", Layout: "grid"}
	b, e := os.ReadFile(h.profile)
	if e == nil {
		if json.Unmarshal(b, &h.Profile) != nil {
			return nil, fmt.Errorf("Revisa el archivo de preferencias dañado en %s", h.profile)
		}
	} else if !os.IsNotExist(e) {
		return nil, e
	}
	if h.Recent == nil {
		h.Recent = map[string]int64{}
	}
	if h.Favorites == nil {
		h.Favorites = map[string]bool{}
	}
	if h.Links == nil {
		h.Links = map[string]Manifest{}
	}
	if e = h.scan(); e != nil {
		return nil, e
	}
	return h, h.save()
}

type Request struct {
	Action, ID string
	Auto       bool
	Prefs      Preferences
	Item       Manifest
}

func (h *Hub) apply(q Request) error {
	var app *App
	for i := range h.Apps {
		if h.Apps[i].ID == q.ID {
			app = &h.Apps[i]
			break
		}
	}
	rescan := false
	switch q.Action {
	case "state":
		return nil
	case "scan":
		rescan = true
	case "preferences":
		if !slices.Contains([]string{"home", "all", "favorites", "recent"}, q.Prefs.Start) || !slices.Contains([]string{"violet", "blue", "mint", "pink"}, q.Prefs.Accent) || !slices.Contains([]string{"grid", "list"}, q.Prefs.Layout) {
			return errors.New("Preferencia no válida")
		}
		h.Prefs = q.Prefs
	case "clear":
		h.Recent = map[string]int64{}
	case "favorite":
		if app == nil {
			return invalid
		}
		if h.Favorites[q.ID] {
			delete(h.Favorites, q.ID)
		} else {
			h.Favorites[q.ID] = true
		}
	case "launch":
		if app != nil && app.Internal {
			h.Recent[q.ID] = time.Now().UnixMilli()
			break
		}
		if app == nil || !validPath(app.path) {
			return invalid
		}
		if !app.External && !within(filepath.Join(h.dir, "apps", q.ID), app.Entry) {
			return invalid
		}
		if e := openLocal(app.path); e != nil {
			return e
		}
		h.Recent[q.ID] = time.Now().UnixMilli()
	case "folder":
		if q.ID == "cinema" || q.ID == "cuatro-bot" || q.ID == "remova" || q.ID == "vocalia" || q.ID == "enlace" {
			return openLocal(filepath.Join(h.dir, "codigo", q.ID))
		}
		if app != nil && app.Internal {
			return openLocal(filepath.Join(h.dir, "apps", app.ID))
		}
		switch q.ID {
		case "@code":
			return openLocal(filepath.Join(h.dir, "codigo"))
		case "@apps":
			return openLocal(filepath.Join(h.dir, "apps"))
		case "@docs":
			return openLocal(filepath.Join(h.dir, "LEEME.txt"))
		}
		if app == nil || !validPath(app.path) {
			return invalid
		}
		if app.External {
			return openLocal(filepath.Dir(app.path))
		}
		return openLocal(filepath.Join(h.dir, "apps", q.ID))
	case "remove":
		if app == nil || !app.External {
			return errors.New("Solo puedes quitar accesos externos")
		}
		delete(h.Links, q.ID)
		delete(h.Favorites, q.ID)
		delete(h.Recent, q.ID)
		rescan = true
	case "project", "link":
		m := q.Item
		m.Name = strings.TrimSpace(m.Name)
		m.Entry = strings.TrimSpace(m.Entry)
		if m.Name == "" || len([]rune(m.Name)) > 60 {
			return errors.New("Elige un nombre de hasta 60 caracteres")
		}
		if m.Category == "" {
			m.Category = "Personal"
		}
		if q.Action == "project" {
			if !slug.MatchString(q.ID) {
				return errors.New("El identificador debe empezar con una letra o número y solo admite letras ASCII, números, guion y guion bajo")
			}
			m.Entry = "index.html"
			m.Version = "1.0.0"
			if err := h.project(q.ID, m); err != nil {
				return err
			}
		} else {
			if !validPath(m.Entry) {
				return invalid
			}
			if q.ID == "" {
				q.ID = "local." + rand.Text()
			} else if app == nil || !app.External {
				return invalid
			}
			for id, other := range h.Links {
				if id != q.ID && strings.EqualFold(filepath.Clean(m.Entry), filepath.Clean(other.Entry)) {
					return errors.New("Ese acceso ya está en la biblioteca")
				}
			}
			h.Links[q.ID] = m
		}
		rescan = true
	default:
		return errors.New("Acción desconocida")
	}
	if rescan {
		if e := h.scan(); e != nil {
			return e
		}
	}
	return h.save()
}

// Genera un proyecto nuevo y nunca sobrescribe el contenido de otro.
func (h *Hub) project(id string, m Manifest) error {
	if !filepath.IsLocal(id) {
		return invalid
	}
	dir := filepath.Join(h.dir, "apps", id)
	if e := os.Mkdir(dir, 0755); e != nil {
		return errors.New("La carpeta ya existe o no se puede crear. Prueba otro identificador y revisa los permisos")
	}
	data, _ := json.MarshalIndent(m, "", "  ")
	html, e := assets.ReadFile("plantilla/index.html")
	if e != nil {
		return e
	}
	if e = os.WriteFile(filepath.Join(dir, "index.html"), html, 0644); e != nil {
		return e
	}
	return os.WriteFile(filepath.Join(dir, "app.json"), data, 0644)
}
