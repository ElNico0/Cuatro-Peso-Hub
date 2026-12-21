package melodia

import (
	"context"

	"embed"

	"encoding/json"
	"errors"
	"fmt"
	"image/jpeg"
	"io"

	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed ui/*
var ui embed.FS
var idRE = regexp.MustCompile("^[0-9A-Za-z_-]{11}$")

var working atomic.Bool
var phase atomic.Int32

var internet = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(r *http.Request, v []*http.Request) error { return http.ErrUseLastResponse }}

const MiB = 1 << 20

func watch(id string) string { return "https://www.youtube.com/watch?v=" + id }
func remote(ctx context.Context, addr string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", addr, nil)
	if err != nil {
		return nil, err
	}
	r, err := internet.Do(req)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil, fmt.Errorf("estado %d", r.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if int64(len(data)) > limit {
		return nil, errors.New("tamaño excesivo")
	}
	return data, err
}
func info(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("v")
	if !idRE.MatchString(id) {
		http.Error(w, "Enlace no válido.", 400)
		return
	}
	if r.URL.Path == "cover" {
		for _, name := range []string{"maxresdefault", "sddefault", "hqdefault", "mqdefault"} {
			b, e := remote(r.Context(), "https://i.ytimg.com/vi/"+id+"/"+name+".jpg", 10*MiB)
			if e == nil && len(b) > 4 && b[0] == 255 && b[1] == 216 {
				w.Header().Set("Content-Type", "image/jpeg")
				w.Write(b)
				return
			}
			if r.Context().Err() != nil {
				return
			}
		}
		http.Error(w, "No se pudo obtener la miniatura.", 404)
		return
	}
	b, e := remote(r.Context(), "https://www.youtube.com/oembed?format=json&url="+url.QueryEscape(watch(id)), 512*1024)
	var data struct {
		Title  string `json:"title"`
		Artist string `json:"author_name"`
	}
	if e != nil || json.Unmarshal(b, &data) != nil || data.Title == "" {
		http.Error(w, "No se encontró el título. Puedes escribirlo manualmente.", 422)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
}
func localTools() string {
	p, _ := os.Executable()
	return filepath.Join(filepath.Dir(p), "apps", "melodia", "bin")
}
func execute(ctx context.Context, dir, tool string, params ...string) (string, error) {
	cmd := exec.CommandContext(ctx, filepath.Join(localTools(), tool+extension), params...)
	cmd.Dir = dir
	hideChild(cmd)
	cmd.WaitDelay = 3 * time.Second
	out, err := cmd.CombinedOutput()
	return string(out), err
}
func download(ctx context.Context, dir string, link sourceLink, format, resolution string) (string, error) {
	selector := "bv*+ba/b/bv"
	sortBy := "res,vcodec:h264,acodec:aac"
	if format == "mp4" && (resolution == "1080" || resolution == "720") {
		sortBy = "res:" + resolution + ",vcodec:h264,acodec:aac"
	}
	if format == "mp3" {
		selector = "ba/b"
	} else if format == "gif" {
		selector = "bv*[ext=gif]/bv*/b"
	}
	args := []string{"--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--playlist-items", "1", "--use-extractors", "youtube,tiktok,vm.tiktok,instagram,twitter", "--age-limit", "17", "--match-filters", "!is_live & !is_upcoming", "--no-progress", "--no-color", "--encoding", "utf-8", "--socket-timeout", "18", "--retries", "2", "--extractor-retries", "1", "--fragment-retries", "2", "--abort-on-unavailable-fragments", "--no-js-runtimes", "--js-runtimes", "deno:" + filepath.Join(localTools(), "deno"+extension), "--ffmpeg-location", localTools(), "-f", selector, "-S", sortBy, "--merge-output-format", "mkv", "--output", "source.%(ext)s", "--", link.URL}
	log, err := execute(ctx, dir, "yt-dlp", args...)
	if err != nil {
		l := strings.ToLower(log)
		switch {
		case strings.Contains(l, "login"), strings.Contains(l, "log in"), strings.Contains(l, "sign in"), strings.Contains(l, "age-restricted"), strings.Contains(l, "members-only"), strings.Contains(l, "private video"):
			return "", errors.New("La plataforma exige verificación o acceso privado. Usa un video público disponible o tu propio archivo.")
		case strings.Contains(l, "no video could be found"), strings.Contains(l, "no video formats"):
			return "", errors.New("La publicación no devolvió un video. Prueba con el enlace directo al clip.")
		case strings.Contains(l, "no suitable extractor"), strings.Contains(l, "unsupported url"):
			return "", errors.New("Ese enlace no abrió un video compatible. Copia la dirección completa desde la publicación.")
		case strings.Contains(l, "blocked"), strings.Contains(l, "403"), strings.Contains(l, "429"):
			return "", errors.New("La plataforma rechazó la descarga. Prueba con un archivo local.")
		case strings.Contains(l, "video unavailable"), strings.Contains(l, "unavailable in"):
			return "", errors.New("Ese video no está disponible. Comprueba el enlace o elige otro video.")
		case strings.Contains(l, "certificate"), strings.Contains(l, "timed out"), strings.Contains(l, "resolve"):
			return "", errors.New("No se pudo conectar a la plataforma. Comprueba tu conexión e inténtalo de nuevo.")
		default:
			return "", errors.New("No se pudo descargar el contenido. Revisa el enlace y la carpeta bin o usa un archivo local.")
		}
	}
	entries, _ := os.ReadDir(dir)
	for _, f := range entries {
		if !f.IsDir() && regexp.MustCompile(`^source\.[a-zA-Z0-9]{2,6}$`).MatchString(f.Name()) && f.Name() != "source.part" {
			return f.Name(), nil
		}
	}
	return "", errors.New("No se encontró contenido público compatible. Los directos y videos restringidos no se admiten.")
}
func convert(ctx context.Context, dir, input string, fields map[string]string, art bool) error {
	rate := fields["rate"]
	switch rate {
	case "128", "192", "256", "320":
	default:
		rate = "192"
	}
	args := ffArgs(input)
	if art {
		args = append(args, "-i", "front.jpg")
	}
	args = append(args, "-map", "0:a:0")
	if art {
		args = append(args, "-map", "1:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic")
	} else {
		args = append(args, "-vn")
	}
	args = append(args, "-map_metadata", "-1", "-map_chapters", "-1", "-c:a", "libmp3lame", "-ar", "44100", "-ac", "2", "-b:a", rate+"k", "-id3v2_version", "3")
	for _, key := range []string{"title", "artist", "album"} {
		if value := strings.TrimSpace(fields[key]); value != "" {
			args = append(args, "-metadata", key+"="+value)
		}
	}
	if art {
		args = append(args, "-metadata:s:v:0", "title=Portada", "-metadata:s:v:0", "comment=Cover (front)")
	}
	args = append(args, "-f", "mp3", "result.mp3")
	_, err := execute(ctx, dir, "ffmpeg", args...)
	if err != nil {
		return errors.New("No se pudo convertir el audio. Comprueba que el archivo contenga una pista de sonido válida y que haya espacio libre.")
	}
	return nil
}
func form(r *http.Request, dir string) (map[string]string, error) {
	mr, e := r.MultipartReader()
	if e != nil {
		return nil, errors.New("Petición no válida.")
	}
	values := map[string]string{}
	for count := 0; count < 24; count++ {
		p, e := mr.NextPart()
		if e == io.EOF {
			return values, nil
		}
		if e != nil {
			return nil, errors.New("No se pudo leer el archivo.")
		}
		key := p.FormName()
		switch key {
		case "media", "art":
			file, limit := "media.bin", int64(2048*MiB)
			if key == "art" {
				file = "front.jpg"
				limit = 12 * MiB
			}
			path := filepath.Join(dir, file)
			f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
			if e != nil {
				return nil, errors.New("No se pudo crear un archivo temporal.")
			}
			n, e := io.Copy(f, io.LimitReader(p, limit+1))
			f.Close()
			if e != nil || n == 0 || n > limit {
				return nil, errors.New("Revisa el archivo. Se admiten hasta 2 GB de audio o video y 12 MB de portada procesada.")
			}
			if key == "art" {
				img, e := os.Open(path)
				if e != nil {
					return nil, e
				}
				c, e := jpeg.DecodeConfig(img)
				img.Close()
				if e != nil || c.Width > 2000 || c.Height > 2000 {
					return nil, errors.New("La portada no es válida. Prueba con otra imagen.")
				}
			}
			values[key] = file
		case "url", "format", "start", "duration", "size", "fps", "resolution", "id", "title", "artist", "album", "rate":
			b, e := io.ReadAll(io.LimitReader(p, 4097))
			if e != nil || len(b) > 4096 || strings.IndexByte(string(b), 0) >= 0 {
				return nil, errors.New("Campo no válido.")
			}
			values[key] = string(b)
		default:
			return nil, errors.New("Campo inesperado.")
		}
	}
	return nil, errors.New("Demasiados campos.")
}
func process(w http.ResponseWriter, r *http.Request) {
	if !working.CompareAndSwap(false, true) {
		http.Error(w, "Hay otra conversión activa.", 409)
		return
	}
	defer working.Store(false)
	defer phase.Store(0)
	phase.Store(1)
	dir, e := os.MkdirTemp("", "Melodia-")
	if e != nil {
		http.Error(w, "No se pudo crear la carpeta temporal.", 500)
		return
	}
	defer os.RemoveAll(dir)
	r.Body = http.MaxBytesReader(w, r.Body, 2062*MiB)
	fields, e := form(r, dir)
	if e != nil {
		http.Error(w, e.Error(), 400)
		return
	}
	ctx, stop := context.WithTimeout(r.Context(), 90*time.Minute)
	defer stop()
	format := fields["format"]
	if format == "" {
		format = "mp3"
	}
	mime := map[string]string{"mp3": "audio/mpeg", "mp4": "video/mp4", "gif": "image/gif"}[format]
	if mime == "" {
		http.Error(w, "Formato no válido.", 400)
		return
	}
	input := fields["media"]
	if input == "" {
		phase.Store(2)
		raw := fields["url"]
		if raw == "" && idRE.MatchString(fields["id"]) {
			raw = watch(fields["id"])
		}
		link, err := parseLink(raw)
		if err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		input, e = download(ctx, dir, link, format, fields["resolution"])
		if e != nil {
			http.Error(w, e.Error(), 422)
			return
		}
	}
	phase.Store(3)
	if format == "mp3" {
		e = convert(ctx, dir, input, fields, fields["art"] != "")
	} else {
		e = video(ctx, dir, input, fields)
	}
	if e != nil {
		http.Error(w, e.Error(), 422)
		return
	}
	phase.Store(4)
	file, e := os.Open(filepath.Join(dir, "result."+format))
	if e != nil {
		http.Error(w, "No se pudo abrir el resultado.", 500)
		return
	}
	defer file.Close()
	stat, e := file.Stat()
	if e != nil || stat.Size() < 20 {
		http.Error(w, "No se pudieron obtener datos del archivo.", 422)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", fmt.Sprint(stat.Size()))
	io.Copy(w, file)
}
func Handler(host, prefix string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob: data:; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
		if r.Host != host || !strings.HasPrefix(r.URL.Path, prefix) || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+host) {
			http.NotFound(w, r)
			return
		}

		r.URL.Path = strings.TrimPrefix(r.URL.Path, prefix)
		switch r.Method + " " + r.URL.Path {
		case "POST welcome":
			welcome(w, r)
		case "POST gallery", "POST asset":
			photoHandler(w, r)
		case "GET meta", "GET cover":
			info(w, r)
		case "POST link":
			b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
			link, e := parseLink(string(b))
			if err != nil || e != nil {
				http.Error(w, "Revisa el enlace. Se admite un video o publicación a la vez.", 400)
				return
			}
			h.Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(link)
		case "POST convert":
			process(w, r)
		case "GET status":
			fmt.Fprint(w, phase.Load())
		case "GET ", "GET index.html", "GET extras.js", "GET fflate.js", "GET extras.css", "GET style.css", "GET client.js", "GET inter.woff2", "GET logo.webp", "GET logo.ico":
			name := r.URL.Path
			if name == "" {
				name = "index.html"
			}
			b, _ := ui.ReadFile("ui/" + name)
			if name == "index.html" && skipWelcome() {
				b = []byte(strings.Replace(string(b), `data-welcome="show"`, `data-welcome="skip"`, 1))
			}
			h.Set("Content-Type", map[string]string{".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".webp": "image/webp", ".ico": "image/x-icon"}[filepath.Ext(name)])
			w.Write(b)
		default:
			http.NotFound(w, r)
		}
	}
}
