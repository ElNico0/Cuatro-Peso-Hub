package main

import (
	"crypto/rand"
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Phone -> Hub: size, sequence, width, height, flags, then an AVC Annex B
// access unit or VP8 frame. A zero-size message keeps a still image live.
// Hub -> phone: seven bounded integers per input, or a keyframe request.
const headerSize = 13
const keyFlag = 1
const controlFlag = 2
const avcFlag = 4
const fastFlag = 8

type videoStream struct {
	id                string
	conn              net.Conn
	once              sync.Once
	done              chan struct{}
	write             sync.Mutex
	mu                sync.Mutex
	viewer            chan []byte
	needsKey          bool
	last              uint32
	lastKey           uint32
	control           bool
	fresh, lastAction time.Time
}

func (v *videoStream) stop() { v.once.Do(func() { close(v.done); v.conn.Close() }) }
func (v *videoStream) command(values [7]uint32) error {
	var buf [28]byte
	for i, x := range values {
		binary.BigEndian.PutUint32(buf[i*4:], x)
	}
	v.write.Lock()
	defer v.write.Unlock()
	v.conn.SetWriteDeadline(time.Now().Add(time.Second))
	_, err := v.conn.Write(buf[:])
	return err
}
func (s *linkSession) receiveVideo(w http.ResponseWriter, r *http.Request) {
	h, ok := w.(http.Hijacker)
	if !ok || r.TLS == nil || r.ProtoMajor != 1 || !strings.EqualFold(r.Header.Get("Upgrade"), "cp-video/2") || r.ContentLength != 0 {
		http.Error(w, "Canal de video no válido", 400)
		return
	}
	conn, rw, e := h.Hijack()
	if e != nil {
		return
	}
	v := &videoStream{id: rand.Text(), conn: conn, done: make(chan struct{})}
	defer v.stop()
	s.Lock()
	if s.closed || s.left || !s.approved || s.stream != nil || s.monitorIDLocked() != "" {
		s.Unlock()
		return
	}
	s.stream = v
	s.seq = 0
	s.frame = nil
	s.Unlock()
	defer func() {
		s.Lock()
		if s.stream == v {
			s.stream = nil
		}
		s.Unlock()
	}()
	conn.SetWriteDeadline(time.Now().Add(4 * time.Second))
	if _, e = rw.WriteString("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: cp-video/2\r\n\r\n"); e != nil {
		return
	}
	if rw.Flush() != nil {
		return
	}
	for {
		conn.SetReadDeadline(time.Now().Add(7 * time.Second))
		var header [headerSize]byte
		if _, e = io.ReadFull(rw, header[:]); e != nil {
			return
		}
		n := binary.BigEndian.Uint32(header[:4])
		seq := binary.BigEndian.Uint32(header[4:8])
		width, height := binary.BigEndian.Uint16(header[8:10]), binary.BigEndian.Uint16(header[10:12])
		flags := header[12]
		if n > 3<<20 || seq == 0 || width < 16 || height < 16 || width > 1920 || height > 1920 || flags > 15 {
			return
		}
		packet := make([]byte, headerSize+int(n))
		copy(packet, header[:])
		if _, e = io.ReadFull(rw, packet[headerSize:]); e != nil {
			return
		}
		s.Lock()
		s.seen = time.Now()
		s.Unlock()
		v.mu.Lock()
		if seq < v.last || n > 0 && seq == v.last {
			v.mu.Unlock()
			return
		}
		v.last = seq
		v.fresh = time.Now()
		v.control = flags&controlFlag != 0
		if flags&keyFlag != 0 && n > 0 {
			v.needsKey = false
			v.lastKey = seq
		}
		need := false
		if v.viewer != nil && (!v.needsKey || n == 0) {
			select {
			case v.viewer <- packet:
			default:
				v.needsKey = true
				need = true
			}
		}
		v.mu.Unlock()
		if need {
			if v.command([7]uint32{}) != nil {
				return
			}
		}
	}
}
func (s *linkSession) getVideo(r *http.Request) *videoStream {
	s.Lock()
	defer s.Unlock()
	if s.closed || s.left || !s.approved || s.stream == nil || r.URL.Query().Get("stream") != s.stream.id {
		return nil
	}
	return s.stream
}
func (s *linkSession) watchVideo(w http.ResponseWriter, r *http.Request) {
	v := s.getVideo(r)
	if v == nil {
		http.Error(w, "Video finalizado", 410)
		return
	}
	frames := make(chan []byte, 4)
	v.mu.Lock()
	if v.viewer != nil {
		v.mu.Unlock()
		http.Error(w, "Visor ocupado", 409)
		return
	}
	v.viewer = frames
	v.needsKey = true
	v.mu.Unlock()
	defer func() { v.mu.Lock(); v.viewer = nil; v.mu.Unlock() }()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store, no-transform")
	ctl := http.NewResponseController(w)
	if ctl.Flush() != nil || v.command([7]uint32{}) != nil {
		return
	}
	for {
		select {
		case <-v.done:
			return
		case <-r.Context().Done():
			return
		case packet := <-frames:
			ctl.SetWriteDeadline(time.Now().Add(4 * time.Second))
			if _, e := w.Write(packet); e != nil {
				return
			}
			if ctl.Flush() != nil {
				return
			}
		}
	}
}
func (s *linkSession) userGesture(w http.ResponseWriter, r *http.Request) {
	v := s.getVideo(r)
	if v == nil {
		http.Error(w, "Transmisión cerrada", 410)
		return
	}
	q := r.URL.Query()
	var args [7]uint32
	for i, key := range []string{"seq", "action", "x", "y", "endX", "endY", "ms"} {
		x, e := strconv.ParseUint(q.Get(key), 10, 32)
		if e != nil || i >= 2 && x > 10000 {
			http.Error(w, "Gesto inválido", 400)
			return
		}
		args[i] = uint32(x)
	}
	if args[0] == 0 || args[1] < 1 || args[1] > 4 || args[6] < 30 || args[6] > 1600 {
		http.Error(w, "Acción inválida", 400)
		return
	}
	v.mu.Lock()
	ok := v.control && v.viewer != nil && v.lastKey > 0 && !v.needsKey && time.Since(v.fresh) < 2500*time.Millisecond && args[0] <= v.last && v.last-args[0] <= 40 && time.Since(v.lastAction) > 35*time.Millisecond
	if ok {
		v.lastAction = time.Now()
	}
	v.mu.Unlock()
	if !ok {
		http.Error(w, "Control inactivo o imagen desactualizada", 409)
		return
	}
	if v.command(args) != nil {
		http.Error(w, "Enlace interrumpido", 410)
		return
	}
	w.WriteHeader(204)
}
