package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"net/http"
	"runtime"
	"time"
)

// A screen must be an independent, non-primary Windows desktop. Its complete
// geometry is pinned when the PC authorizes it. Never fall back to the primary.
type secondDisplay struct {
	Device              string
	X, Y, Width, Height int
}

func (d secondDisplay) label() string {
	return fmt.Sprintf("%s · %d × %d", d.Device, d.Width, d.Height)
}

type monitorConfig struct {
	display    secondDisplay
	id         string
	limit, fps int
	begun      time.Time
	live       bool
	ctx        context.Context
	cancel     context.CancelFunc
}

const monitorTTL = 2 * time.Minute

func (m *monitorConfig) size() (int, int) {
	d := m.display
	n := max(d.Width, d.Height, m.limit)
	return max(1, d.Width*m.limit/n), max(1, d.Height*m.limit/n)
}

// Methods ending in Locked must be called with the link session locked.
func (s *linkSession) stopMonitorLocked(reason string) {
	if s.monitor != nil {
		s.monitor.cancel()
		s.monitor = nil
	}
	s.monitorNotice = reason
}
func (s *linkSession) monitorIDLocked() string {
	m := s.monitor
	if m == nil {
		return ""
	}
	if !m.live && time.Since(m.begun) > monitorTTL {
		s.stopMonitorLocked("La invitación caducó. Puedes volver a enviarla.")
		return ""
	}
	return m.id
}
func (s *linkSession) monitorStatusLocked() map[string]any {
	id := s.monitorIDLocked()
	status := map[string]any{"id": id, "message": s.monitorNotice, "compatible": s.monitorSupported}
	if m := s.monitor; m != nil {
		status["live"] = m.live
		status["display"] = m.display.label()
		status["seconds"] = max(0, int((monitorTTL - time.Since(m.begun)).Seconds()))
	}
	return status
}
func (s *linkSession) armMonitor(d secondDisplay, quality string) error {
	limit, fps := 1280, 24
	switch quality {
	case "light":
		limit, fps = 960, 15
	case "sharp":
		limit, fps = 1920, 20
	case "balanced":
	default:
		return errors.New("Calidad no válida.")
	}
	s.Lock()
	defer s.Unlock()
	if !s.approved || s.closed || s.left || !s.monitorSupported {
		return errors.New("Vincula Enlace 1.2.0 en el teléfono.")
	}
	if s.stream != nil || s.seq != 0 && time.Since(s.frameAt) < 8*time.Second {
		return errors.New("Detén primero la transmisión de Android.")
	}
	if s.monitorIDLocked() != "" {
		return errors.New("Ya hay una pantalla seleccionada.")
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.monitor = &monitorConfig{display: d, id: rand.Text(), limit: limit, fps: fps, begun: time.Now(), ctx: ctx, cancel: cancel}
	s.monitorNotice = ""
	return nil
}

// Called only through the authenticated, same-origin desktop routes.
func (s *linkSession) monitorDesktop(w http.ResponseWriter, r *http.Request, action string) {
	switch action {
	case "monitor-end":
		s.Lock()
		s.stopMonitorLocked("")
		s.Unlock()
		w.WriteHeader(204)
		return
	case "monitor-driver", "monitor-settings":
		if !openMonitorHelp(action) {
			http.Error(w, "Abre Configuración de pantalla desde Windows o consulta la guía del Hub.", 503)
			return
		}
		w.WriteHeader(204)
		return
	}
	list, err := extendedDisplays()
	if err != nil {
		http.Error(w, err.Error(), 503)
		return
	}
	if action == "monitors" {
		screens := make([]map[string]string, 0, len(list))
		for _, d := range list {
			screens = append(screens, map[string]string{"id": d.Device, "name": d.label()})
		}
		linkJSON(w, screens)
		return
	}
	for _, d := range list {
		if d.Device == r.URL.Query().Get("display") {
			if err := s.armMonitor(d, r.URL.Query().Get("quality")); err != nil {
				http.Error(w, err.Error(), 409)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	http.Error(w, "Elige una pantalla extendida disponible y vuelve a intentarlo.", 409)
}

type screenSource interface {
	frame() (*image.RGBA, error)
	close()
}
type screenFactory func(*monitorConfig) (screenSource, error)

// Only the paired phone can consume the one-time invitation. A fresh invitation
// is required after every stop, disconnect, topology change or capture error.
func (s *linkSession) monitorStream(w http.ResponseWriter, r *http.Request, open screenFactory) {
	s.Lock()
	id := s.monitorIDLocked()
	m := s.monitor
	if id == "" || r.URL.Query().Get("id") != id || m.live || s.closed || s.left || !s.approved || s.stream != nil {
		s.Unlock()
		http.Error(w, "La invitación no está disponible.", 409)
		return
	}
	m.live = true
	s.Unlock()
	notice := "El teléfono dejó de usar la pantalla."
	defer func() {
		s.Lock()
		defer s.Unlock()
		if s.monitor == m {
			s.stopMonitorLocked(notice)
		}
	}()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	src, e := open(m)
	if e != nil {
		notice = "No se pudo capturar esa pantalla. Revisa el modo Extender y actualiza la lista."
		http.Error(w, notice, 503)
		return
	}
	defer src.close()
	w.Header().Set("Content-Type", "application/x-cph-monitor")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	rc := http.NewResponseController(w)
	var packet bytes.Buffer
	var header [4]byte
	tick := time.NewTicker(time.Second / time.Duration(m.fps))
	defer tick.Stop()
	// The endpoint is response-only. Each JPEG has a 4-byte network-order size.
	// Backpressure limits the capture to one in-flight frame.
	for {
		if m.ctx.Err() != nil || r.Context().Err() != nil {
			return
		}
		im, err := src.frame()
		if err != nil {
			notice = "Se interrumpió la captura. Comprueba las pantallas de Windows y vuelve a elegir una."
			return
		}
		packet.Reset()
		if jpeg.Encode(&packet, im, &jpeg.Options{Quality: 82}) != nil || packet.Len() > 4<<20 {
			notice = "No se pudo codificar la pantalla."
			return
		}
		if m.ctx.Err() != nil || r.Context().Err() != nil {
			return
		}
		binary.BigEndian.PutUint32(header[:], uint32(packet.Len()))
		_ = rc.SetWriteDeadline(time.Now().Add(5 * time.Second))
		if _, err = w.Write(header[:]); err != nil {
			return
		}
		if _, err = w.Write(packet.Bytes()); err != nil {
			return
		}
		if rc.Flush() != nil {
			return
		}
		select {
		case <-m.ctx.Done():
			return
		case <-r.Context().Done():
			return
		case <-tick.C:
		}
	}
}
