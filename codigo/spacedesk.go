package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	qrcode "github.com/skip2/go-qrcode"
)

// No driver is distributed with the Hub. The vendor labels the x64 package
// "Windows 11" for both 10 and 11. Review size, hash and MSI IDs together.
const (
	sdPackage       = "2.2.36"
	sdURL           = "https://downloads.spacedesk.net/downloads/spacedesk_driver_Win_11_64_v2236.msi"
	sdBytes   int64 = 5173248
	sdDigest        = "64af2ea5cf1f25929b1c8cf43b7b14325e3dcf689ab7e0079cd7a02f13d3f364"
	sdPlay          = "https://play.google.com/store/apps/details?id=ph.spacedesk.beta"
	sdSite          = "https://www.spacedesk.net/download/"
)

type deskSystem struct {
	Available                bool
	Installed                bool
	Version                  string
	Service                  string
	Console                  bool
	CanRemove                bool
	Screens                  int
	Identified               bool
	Addresses                []string
	productCode, consolePath string
}
type deskJob struct {
	Phase, Message string
	Received       int64
}
type deskManager struct {
	mu     sync.Mutex
	job    deskJob
	cancel context.CancelFunc
}

func (m *deskManager) snapshot() deskJob {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.job
}
func (m *deskManager) busyLocked() bool {
	switch m.job.Phase {
	case "download", "verify", "install", "remove":
		return true
	}
	return false
}
func (m *deskManager) begin(action string, sys deskSystem) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.busyLocked() {
		return errors.New("Hay una operación de spacedesk en curso.")
	}
	if !sys.Available {
		return errors.New("Requiere Windows x64.")
	}
	switch action {
	case "install":
		if sys.Installed {
			return errors.New("El controlador ya está instalado. Actualiza el estado.")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
		m.cancel = cancel
		m.job = deskJob{Phase: "download", Message: "Descargando desde spacedesk…"}
		go func() {
			defer cancel()
			message, err := m.install(ctx)
			m.finish(message, err)
		}()
	case "remove":
		if !sys.Installed || !sys.CanRemove || sys.productCode == "" {
			return errors.New("Usa Aplicaciones de Windows para desinstalar esta versión.")
		}
		m.job = deskJob{Phase: "remove", Message: "Confirma la desinstalación en Windows."}
		go func() {
			msg, err := runDeskInstaller(false, sys.productCode)
			m.finish(msg, err)
		}()
	default:
		return errors.New("Operación no disponible.")
	}
	return nil
}
func (m *deskManager) finish(message string, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.cancel = nil
	m.job.Phase = "done"
	m.job.Message = message
	if errors.Is(err, context.Canceled) {
		m.job.Message = "Descarga cancelada."
		return
	}
	if err != nil {
		m.job.Phase = "error"
		m.job.Message = err.Error()
	}
}
func (m *deskManager) abort() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.cancel == nil || m.job.Phase != "download" {
		return errors.New("Si el instalador ya se abrió, cancela desde Windows.")
	}
	m.cancel()
	return nil
}
func (m *deskManager) install(ctx context.Context) (string, error) {
	dir, e := os.MkdirTemp("", "CuatroPeso-spacedesk-")
	if e != nil {
		return "", errors.New("Windows no pudo crear la carpeta temporal.")
	}
	defer os.RemoveAll(dir)
	file := filepath.Join(dir, "spacedesk_driver_Win_11_64_v2236.msi")
	client := &http.Client{Timeout: 150 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if err := downloadDesk(ctx, client, file, func(n int64) { m.mu.Lock(); m.job.Received = n; m.mu.Unlock() }); err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		return "", err
	}
	m.mu.Lock()
	m.job.Phase = "verify"
	m.job.Message = "Verificando la firma del instalador…"
	m.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if !verifyDeskSignature(file) {
		return "", errors.New("Windows no pudo validar la firma del MSI. Instalación cancelada.")
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	m.mu.Lock()
	m.job.Phase = "install"
	m.job.Message = "Completa el asistente de Windows. El Hub actualizará el estado al terminar."
	m.mu.Unlock()
	return runDeskInstaller(true, file)
}

// A short body, redirected URL, HTML error or newer installer must never run.
func downloadDesk(ctx context.Context, client *http.Client, name string, progress func(int64)) error {
	req, err := http.NewRequestWithContext(ctx, "GET", sdURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept-Encoding", "identity")
	res, err := client.Do(req)
	if err != nil {
		return errors.New("No se pudo descargar el instalador. Comprueba tu conexión o abre la página oficial.")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.ContentLength >= 0 && res.ContentLength != sdBytes {
		return errors.New("El paquete de spacedesk cambió o ya no está disponible. Usa la descarga oficial.")
	}
	f, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return errors.New("No se pudo crear el archivo temporal.")
	}
	keep := false
	defer func() {
		if !keep {
			os.Remove(name)
		}
	}()
	h := sha256.New()
	meter := &sdMeter{notify: progress}
	n, err := io.Copy(io.MultiWriter(f, h, meter), io.LimitReader(res.Body, sdBytes+1))
	closed := f.Close()
	if err != nil || closed != nil || ctx.Err() != nil || n != sdBytes || fmt.Sprintf("%x", h.Sum(nil)) != sdDigest {
		return errors.New("No se pudo verificar el paquete completo. Se descartó la descarga.")
	}
	keep = true
	return nil
}

type sdMeter struct {
	n      int64
	notify func(int64)
}

func (p *sdMeter) Write(b []byte) (int, error) {
	p.n += int64(len(b))
	p.notify(p.n)
	return len(b), nil
}

// Reached only in the PC's authenticated window, after checking HTTP origin.
// The phone cannot manage installation or change display settings.
func (m *deskManager) handle(w http.ResponseWriter, r *http.Request, op string) {
	if r.Method != "POST" {
		http.Error(w, "Se requiere POST.", 405)
		return
	}
	var e error
	switch op {
	case "status":
		sys := inspectDesk()
		for _, n := range lanList() {
			sys.Addresses = append(sys.Addresses, n.IP)
		}
		linkJSON(w, map[string]any{"system": sys, "job": m.snapshot(), "version": sdPackage, "bytes": sdBytes})
		return
	case "qr":
		data, err := qrcode.Encode(sdPlay, qrcode.Medium, 320)
		if err != nil {
			http.Error(w, "No se pudo mostrar el QR.", 500)
			return
		}
		linkJSON(w, map[string]string{"qr": "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)})
		return
	case "install", "remove", "extend":
		if r.Header.Get("X-Hub-Confirm") != op {
			http.Error(w, "Confirma la acción en el Hub.", 403)
			return
		}
		if op == "extend" {
			e = deskAction(op)
		} else {
			e = m.begin(op, inspectDesk())
		}
	case "cancel":
		e = m.abort()
	case "console", "settings", "play", "website", "apps":
		e = deskAction(op)
	default:
		http.NotFound(w, r)
		return
	}
	if e != nil {
		http.Error(w, e.Error(), 409)
		return
	}
	w.WriteHeader(204)
}
