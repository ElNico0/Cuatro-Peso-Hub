package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type testMonitor struct{ image *image.RGBA }

func (v *testMonitor) frame() (*image.RGBA, error) { return v.image, nil }
func (v *testMonitor) close()                      {}
func sampleScreen(m *monitorConfig) (screenSource, error) {
	w, h := m.size()
	return &testMonitor{image.NewRGBA(image.Rect(0, 0, w, h))}, nil
}
func TestMonitorControl(t *testing.T) {
	d := secondDisplay{Device: "DISPLAY2", X: -1920, Width: 1920, Height: 1080}
	s := &linkSession{id: "desktop", token: "phone", monitorSupported: true}
	b := &bridge{current: s}
	if s.armMonitor(d, "balanced") == nil {
		t.Fatal("unapproved")
	}
	s.approved = true
	if s.armMonitor(d, "other") == nil {
		t.Fatal("unknown preset")
	}
	s.stream = &videoStream{}
	if s.armMonitor(d, "sharp") == nil {
		t.Fatal("conflicting screen")
	}
	s.stream = nil
	if err := s.armMonitor(d, "balanced"); err != nil {
		t.Fatal(err)
	}
	m := s.monitor
	if w, h := m.size(); w != 1280 || h != 720 {
		t.Fatal(w, h)
	}
	if s.armMonitor(d, "light") == nil {
		t.Fatal("cannot replace an offer in use")
	}
	get := func(route, auth string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "https://localhost/"+route, nil)
		r.Header.Set("Authorization", "Bearer "+auth)
		w := httptest.NewRecorder()
		s.mobile(w, r)
		return w
	}
	if get("monitor?id="+m.id, "wrong").Code != 403 || get("monitor?id=wrong", "phone").Code != 409 {
		t.Fatal("unexpected access")
	}
	if get("monitor-share", "phone").Code != 404 || get("monitor-driver", "phone").Code != 404 {
		t.Fatal("desktop only")
	}
	var v struct {
		MonitorID    string
		MaxFileBytes int64
	}
	if json.Unmarshal(get("status", "phone").Body.Bytes(), &v) != nil || v.MonitorID != m.id || v.MaxFileBytes != 10<<30 {
		t.Fatal("missing capability", v)
	}
	m.begun = time.Now().Add(-monitorTTL - time.Second)
	if get("monitor?id="+m.id, "phone").Code != 409 || m.ctx.Err() == nil {
		t.Fatal("expired")
	}
	if err := s.armMonitor(d, "sharp"); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "http://localhost/monitor-end?session=desktop", nil)
	w := httptest.NewRecorder()
	b.desktop(w, r, "monitor-end", "localhost")
	if w.Code != 403 || s.monitor == nil {
		t.Fatal("missing origin")
	}
	r.Header.Set("Origin", "http://localhost")
	w = httptest.NewRecorder()
	b.desktop(w, r, "monitor-end", "localhost")
	if w.Code != 204 || s.monitor != nil {
		t.Fatal("end failed")
	}
}

func TestMonitorVideoOverTLS(t *testing.T) {
	s := &linkSession{approved: true, monitorSupported: true}
	if e := s.armMonitor(secondDisplay{Device: "DISPLAY2", Width: 640, Height: 360}, "light"); e != nil {
		t.Fatal(e)
	}
	m := s.monitor
	// Only the capture device is simulated. Use the production TLS response framing.
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.monitorStream(w, r, sampleScreen) }))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", srv.URL+"/monitor?id="+m.id, nil)
	res, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "application/x-cph-monitor" {
		t.Fatal(res.Status)
	}
	for i := 0; i < 3; i++ {
		var size uint32
		if binary.Read(res.Body, binary.BigEndian, &size) != nil || size < 4 || size > 4<<20 {
			t.Fatal("bad header", size)
		}
		data := make([]byte, size)
		if _, e := io.ReadFull(res.Body, data); e != nil {
			t.Fatal(e)
		}
		bitmap, e := jpeg.Decode(bytes.NewReader(data))
		if e != nil || bitmap.Bounds() != image.Rect(0, 0, 640, 360) {
			t.Fatal("bad frame", e)
		}
	}
	duplicate, err := srv.Client().Do(req.Clone(ctx))
	if err != nil {
		t.Fatal(err)
	}
	duplicate.Body.Close()
	if duplicate.StatusCode != 409 {
		t.Fatal("duplicate viewer")
	}
	s.Lock()
	s.stopMonitorLocked("")
	s.Unlock()
	if _, e := io.Copy(io.Discard, res.Body); e != nil {
		t.Fatal(e)
	}
	if ctx.Err() != nil {
		t.Fatal("slow shutdown")
	}
}
