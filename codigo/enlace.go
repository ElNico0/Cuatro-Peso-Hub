package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image/jpeg"
	"io"
	"math/big"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	qrcode "github.com/skip2/go-qrcode"
)

const (
	linkMax          int64 = 10 << 30
	linkSessionLimit int64 = 10 << 30
	linkFileCount          = 100
)

type bridge struct {
	sd deskManager
	sync.Mutex
	current *linkSession
}
type linkFile struct {
	ID, Name  string
	Size      int64
	FromPhone bool
}
type linkSession struct {
	monitor          *monitorConfig
	monitorNotice    string
	monitorSupported bool
	stream           *videoStream
	avc              bool
	sync.Mutex
	server                                  *http.Server
	id, dir, invite, token, code, qr, phone string
	created, desk, seen, frameAt            time.Time
	approved, closed, left                  bool
	frame                                   []byte
	seq                                     int
	files                                   []linkFile
	writing                                 [2]bool
	reserved                                int64
}
type linkAddress struct{ IP, Name string }

func lanList() []linkAddress {
	out := []linkAddress{}
	devices, _ := net.Interfaces()
	for _, d := range devices {
		if d.Flags&net.FlagUp == 0 || d.Flags&net.FlagLoopback != 0 {
			continue
		}
		addresses, _ := d.Addrs()
		for _, a := range addresses {
			ip, _, e := net.ParseCIDR(a.String())
			if e == nil && ip.To4() != nil && ip.IsPrivate() {
				out = append(out, linkAddress{ip.String(), d.Name})
			}
		}
	}
	return out
}

func startLink(ip net.IP) (*linkSession, error) {
	key, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if e != nil {
		return nil, e
	}
	now := time.Now()
	tpl := &x509.Certificate{Subject: pkix.Name{CommonName: "Cuatro Peso Enlace"}, SerialNumber: big.NewInt(now.UnixNano()), NotBefore: now.Add(-24 * time.Hour), NotAfter: now.Add(24 * time.Hour), IPAddresses: []net.IP{ip}, KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, e := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if e != nil {
		return nil, e
	}
	ln, e := net.ListenTCP("tcp4", &net.TCPAddr{IP: ip})
	if e != nil {
		return nil, e
	}
	s := &linkSession{created: now, desk: now, id: rand.Text(), invite: rand.Text()}
	payload := fmt.Sprintf("CPH1|%s|%s|%x", ln.Addr(), s.invite, sha256.Sum256(der))
	img, e := qrcode.Encode(payload, qrcode.Medium, 420)
	if e != nil {
		ln.Close()
		return nil, e
	}
	s.qr = "data:image/png;base64," + base64.StdEncoding.EncodeToString(img)
	s.dir, e = os.MkdirTemp("", "CuatroPeso-Enlace-")
	if e != nil {
		ln.Close()
		return nil, e
	}
	config := &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}}
	s.server = &http.Server{Handler: http.HandlerFunc(s.mobile), ReadHeaderTimeout: 8 * time.Second, IdleTimeout: 35 * time.Second, ReadTimeout: 4 * time.Hour, WriteTimeout: 4 * time.Hour, MaxHeaderBytes: 8192}
	go s.server.Serve(tls.NewListener(ln, config))
	return s, nil
}
func (b *bridge) close(id string) {
	b.Lock()
	s := b.current
	if s == nil || id != "" && id != s.id {
		b.Unlock()
		return
	}
	b.current = nil
	b.Unlock()
	s.Lock()
	s.closed = true
	s.stopMonitorLocked("")
	if s.stream != nil {
		s.stream.stop()
	}
	s.frame = nil
	s.token = ""
	s.Unlock()
	s.server.Close()
	os.RemoveAll(s.dir)
}
func (b *bridge) watch(s *linkSession) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		s.Lock()
		expired := s.left || time.Since(s.desk) > 50*time.Second || (!s.approved && time.Since(s.created) > 3*time.Minute) || time.Since(s.created) > 4*time.Hour || (!s.seen.IsZero() && time.Since(s.seen) > 2*time.Minute)
		closed := s.closed
		s.Unlock()
		if closed {
			return
		}
		if expired {
			b.close(s.id)
			return
		}
	}
}
func linkJSON(w http.ResponseWriter, data any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
}
func (b *bridge) desktop(w http.ResponseWriter, r *http.Request, rest, host string) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == "GET" && (rest == "" || rest == "style.css" || rest == "client.js" || rest == "video.js" || rest == "spacedesk.js" || rest == "spacedesk.css" || rest == "inter.woff2") {
		filename := "enlace/" + rest
		switch rest {
		case "":
			filename += "index.html"
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
		case "style.css", "spacedesk.css":
			w.Header().Set("Content-Type", "text/css")
		case "client.js", "video.js", "spacedesk.js":
			w.Header().Set("Content-Type", "text/javascript")
		case "inter.woff2":
			filename = "ui/inter.woff2"
			w.Header().Set("Content-Type", "font/woff2")
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'")
		data, _ := assets.ReadFile(filename)
		w.Write(data)
		return
	}
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host {
		if r.Method != "GET" || (rest != "file" && rest != "frame") {
			http.Error(w, "Solicitud no válida", 403)
			return
		}
	}
	if strings.HasPrefix(rest, "spacedesk/") {
		b.sd.handle(w, r, strings.TrimPrefix(rest, "spacedesk/"))
		return
	}
	q := r.URL.Query()
	if rest == "networks" {
		linkJSON(w, lanList())
		return
	}
	if rest == "start" {
		for _, a := range lanList() {
			if q.Get("ip") != a.IP {
				continue
			}
			b.Lock()
			if b.current != nil {
				b.Unlock()
				http.Error(w, "Ya hay una sesión abierta.", 409)
				return
			}
			s, e := startLink(net.ParseIP(a.IP))
			if e != nil {
				b.Unlock()
				http.Error(w, "No se pudo abrir la conexión local.", 503)
				return
			}
			b.current = s
			b.Unlock()
			go b.watch(s)
			s.Lock()
			defer s.Unlock()
			linkJSON(w, map[string]string{"id": s.id, "qr": s.qr})
			return
		}
		http.Error(w, "Elige una interfaz de red privada disponible.", 400)
		return
	}
	b.Lock()
	s := b.current
	b.Unlock()
	if s == nil || s.id != q.Get("session") {
		http.Error(w, "La sesión terminó. Genera otro QR.", 410)
		return
	}
	if rest == "stop" {
		b.close(s.id)
		w.WriteHeader(204)
		return
	}
	s.Lock()
	s.desk = time.Now()
	switch rest {
	case "status":
		defer s.Unlock()
		seq := s.seq
		if time.Since(s.frameAt) > 8*time.Second {
			seq = 0
		}
		s.avc = q.Get("avc") == "1"
		streamID := ""
		if s.stream != nil {
			streamID = s.stream.id
		}
		linkJSON(w, map[string]any{
			"monitor": s.monitorStatusLocked(), "maxBytes": linkSessionLimit, "maxFileBytes": linkMax, "maxFiles": linkFileCount,
			"reserved": s.reserved, "slotsUsed": s.slotsUsed(),
			"video": streamID, "phone": s.phone, "code": s.code, "approved": s.approved, "files": s.files, "seq": seq, "ttl": max(0, 180-int(time.Since(s.created).Seconds())), "receiving": s.writing[1], "away": s.approved && time.Since(s.seen) > 10*time.Second})
		return
	case "accept":
		defer s.Unlock()
		if s.code == "" || s.code != q.Get("code") || time.Since(s.created) > 3*time.Minute {
			http.Error(w, "El código caducó.", 409)
			return
		}
		s.approved = true
		w.WriteHeader(204)
		return
	}
	ready := s.approved && !s.closed
	s.Unlock()
	if !ready {
		http.Error(w, "Primero confirma el teléfono.", 403)
		return
	}
	switch rest {
	case "monitors", "monitor-share", "monitor-end", "monitor-driver", "monitor-settings":
		s.monitorDesktop(w, r, rest)
	case "watch":
		s.watchVideo(w, r)
	case "gesture":
		s.userGesture(w, r)
	case "frame":
		s.Lock()
		data := s.frame
		if time.Since(s.frameAt) > 8*time.Second {
			data = nil
		}
		if data != nil {
			seq := fmt.Sprint(s.seq)
			w.Header().Set("X-Frame", seq)
			if q.Get("since") == seq {
				data = nil
			}
		}
		s.Unlock()
		if data == nil {
			w.WriteHeader(204)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		w.Write(data)
	case "put":
		s.put(w, r, false)
	case "file":
		s.send(w, r, false)
	case "remove":
		s.remove(w, q.Get("id"))
	default:
		http.NotFound(w, r)
	}
}

// The phone listens to no ports. This isolated TLS handler never serves Hub APIs or paths.
func (s *linkSession) mobile(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("Origin") != "" {
		http.NotFound(w, r)
		return
	}
	auth := r.Header.Get("Authorization")
	s.Lock()
	if r.URL.Path == "/pair" && r.Method == "POST" {
		defer s.Unlock()
		if s.closed || s.invite == "" || auth != "Bearer "+s.invite || time.Since(s.created) > 3*time.Minute {
			http.Error(w, "QR inválido o ya utilizado.", 403)
			return
		}
		n, e := rand.Int(rand.Reader, big.NewInt(1000000))
		if e != nil {
			http.Error(w, "Error de conexión", 500)
			return
		}
		s.monitorSupported = r.URL.Query().Get("monitor") == "1"
		s.phone = cleanLabel(r.URL.Query().Get("name"))
		s.invite = ""
		s.qr = ""
		s.token = rand.Text()
		s.code = fmt.Sprintf("%06d", n)
		s.seen = time.Now()
		linkJSON(w, map[string]string{"token": s.token, "code": s.code})
		return
	}
	if s.token == "" || s.closed || auth != "Bearer "+s.token {
		s.Unlock()
		http.Error(w, "Sesión finalizada", 403)
		return
	}
	s.seen = time.Now()
	if r.URL.Path == "/status" && r.Method == "GET" {
		defer s.Unlock()
		files := []linkFile{}
		if s.approved {
			for _, f := range s.files {
				if !f.FromPhone {
					files = append(files, f)
				}
			}
		}
		linkJSON(w, map[string]any{"monitorId": s.monitorIDLocked(), "avc": s.avc, "approved": s.approved, "files": files, "protocol": 3, "maxFileBytes": linkMax, "maxBytes": linkSessionLimit, "reserved": s.reserved, "slotsUsed": s.slotsUsed(), "maxFiles": linkFileCount})
		return
	}
	if r.URL.Path == "/bye" && r.Method == "POST" {
		s.left = true
		s.stopMonitorLocked("")
		if s.stream != nil {
			s.stream.stop()
		}
		s.token = ""
		s.frame = nil
		s.seq = 0
		s.Unlock()
		w.WriteHeader(204)
		return
	}
	ok := s.approved
	s.Unlock()
	if !ok {
		http.Error(w, "Falta confirmar en Windows", 403)
		return
	}
	switch r.Method + " " + r.URL.Path {
	case "GET /monitor":
		s.monitorStream(w, r, openScreen)
	case "GET /video":
		s.receiveVideo(w, r)
	case "POST /put":
		s.put(w, r, true)
	case "GET /file":
		s.send(w, r, true)
	case "POST /frame":
		data, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 2<<20))
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
		if e != nil || err != nil || cfg.Width > 1920 || cfg.Height > 1920 {
			http.Error(w, "Imagen no válida", 400)
			return
		}
		s.Lock()
		if s.monitorIDLocked() != "" {
			s.Unlock()
			http.Error(w, "Detén primero el segundo monitor.", 409)
			return
		}
		s.frame = data
		s.frameAt = time.Now()
		s.seq++
		s.Unlock()
		w.WriteHeader(204)
	case "POST /pause":
		s.Lock()
		s.frame = nil
		s.seq = 0
		s.Unlock()
		w.WriteHeader(204)
	default:
		http.NotFound(w, r)
	}
}
func cleanLabel(v string) string {
	v = strings.Map(func(c rune) rune {
		if c < 32 || c == 127 || strings.ContainsRune("/\\:*?\"<>|", c) || c >= 0x202a && c <= 0x202e || c >= 0x2066 && c <= 0x2069 {
			return '_'
		}
		return c
	}, v)
	v = strings.Trim(v, ". ")
	if v == "" || !filepath.IsLocal(v) {
		return "Archivo"
	}
	if len(v) > 220 {
		return "Archivo" + safeExt(v)
	}
	return v
}
func safeExt(v string) string {
	e := filepath.Ext(v)
	if len(e) > 16 {
		return ""
	}
	return e
}

// Called with the session lock held. In-flight uploads occupy a slot too.
func (s *linkSession) slotsUsed() int {
	count := len(s.files)
	for _, active := range s.writing {
		if active {
			count++
		}
	}
	return count
}
func (s *linkSession) put(w http.ResponseWriter, r *http.Request, mobile bool) {
	idx := 0
	if mobile {
		idx = 1
	}
	s.Lock()
	// Reserve space before streaming so simultaneous uploads cannot exceed the shared limit.
	allowance := min(int64(linkMax), linkSessionLimit-s.reserved)
	switch {
	case s.closed:
		s.Unlock()
		http.Error(w, "La sesión terminó.", 410)
		return
	case s.writing[idx]:
		s.Unlock()
		http.Error(w, "Espera a que termine el envío en curso.", 409)
		return
	case r.ContentLength > linkMax:
		s.Unlock()
		http.Error(w, "El archivo supera 10 GiB.", 413)
		return
	case s.slotsUsed() >= linkFileCount:
		s.Unlock()
		http.Error(w, "Ya hay 100 archivos en la sesión. Guarda y quita algunos para continuar.", 413)
		return
	case r.ContentLength > allowance || allowance <= 0:
		s.Unlock()
		http.Error(w, "La sesión admite 10 GiB en total. Guarda y quita archivos para liberar espacio.", 413)
		return
	}
	if r.ContentLength >= 0 {
		allowance = r.ContentLength
	}
	s.writing[idx] = true
	s.reserved += allowance
	s.Unlock()
	id := rand.Text()
	name := cleanLabel(r.URL.Query().Get("name"))
	path := filepath.Join(s.dir, id)
	keep := false
	defer func() {
		if !keep {
			s.Lock()
			defer s.Unlock()
			s.writing[idx] = false
			s.reserved -= allowance
			os.Remove(path)
			if s.closed {
				os.Remove(s.dir)
			}
		}
	}()
	f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		http.Error(w, "Sin almacenamiento temporal", 507)
		return
	}
	n, e := io.Copy(f, http.MaxBytesReader(w, r.Body, allowance))
	ce := f.Close()
	var tooLarge *http.MaxBytesError
	if errors.As(e, &tooLarge) {
		http.Error(w, "El archivo supera 10 GiB o el espacio disponible en la sesión.", 413)
		return
	}
	var diskErr *os.PathError
	if errors.As(e, &diskErr) || ce != nil {
		http.Error(w, "No se pudo guardar el archivo temporal. Revisa el espacio libre del PC.", 507)
		return
	}
	if e != nil || r.ContentLength >= 0 && n != r.ContentLength {
		http.Error(w, "Transferencia incompleta o archivo demasiado grande", 400)
		return
	}
	s.Lock()
	if !s.closed {
		s.files = append(s.files, linkFile{id, name, n, mobile})
		s.reserved -= allowance - n
		s.writing[idx] = false
		keep = true
	}
	s.Unlock()
	if !keep {
		http.Error(w, "La sesión terminó.", 410)
		return
	}
	w.WriteHeader(204)
}
func (s *linkSession) send(w http.ResponseWriter, r *http.Request, mobile bool) {
	s.Lock()
	var item linkFile
	for _, f := range s.files {
		if f.ID == r.URL.Query().Get("id") && mobile != f.FromPhone {
			item = f
			break
		}
	}
	s.Unlock()
	if item.ID == "" {
		http.NotFound(w, r)
		return
	}
	path := filepath.Join(s.dir, item.ID)
	f, e := os.Open(path)
	if e != nil {
		http.NotFound(w, r)
		return
	}
	defer func() {
		f.Close()
		s.Lock()
		if s.closed {
			os.Remove(path)
			os.Remove(s.dir)
		}
		s.Unlock()
	}()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": item.Name}))
	http.ServeContent(w, r, item.Name, time.Time{}, f)
}
func (s *linkSession) remove(w http.ResponseWriter, id string) {
	s.Lock()
	defer s.Unlock()
	for i, f := range s.files {
		if f.ID == id {
			if os.Remove(filepath.Join(s.dir, id)) != nil {
				http.Error(w, "El archivo sigue en uso", 409)
				return
			}
			s.files = append(s.files[:i], s.files[i+1:]...)
			s.reserved -= f.Size
			w.WriteHeader(204)
			return
		}
	}
	http.Error(w, "Archivo no disponible", 404)
}
