package main

import (
	"encoding/binary"
	"io"
	"net"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestVideoAuthorization(t *testing.T) {
	hub, phone := net.Pipe()
	defer hub.Close()
	defer phone.Close()
	v := &videoStream{conn: hub, id: "current", done: make(chan struct{}), last: 81, lastKey: 63, fresh: time.Now()}
	s := &linkSession{stream: v, id: "desktop", token: "phone", approved: true, created: time.Now()}
	b := bridge{current: s}
	const normal = "session=desktop&stream=current&seq=80&action=1&x=5020&y=3500&endX=5020&endY=6000&ms=160"
	check := func(query, origin string, status int) {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "http://localhost/gesture?"+query, nil)
		r.Header.Set("Origin", origin)
		b.desktop(w, r, "gesture", "localhost")
		if w.Code != status {
			t.Fatalf("got %d, expected %d on %s", w.Code, status, query)
		}
	}
	const local = "http://localhost"
	check(normal, "https://example.org", 403)
	check(strings.Replace(normal, "desktop", "expired", 1), local, 410)
	check(strings.Replace(normal, "current", "previous", 1), local, 410)
	check(strings.Replace(normal, "action=1", "action=7", 1), local, 400)
	check(strings.Replace(normal, "y=3500", "y=10001", 1), local, 400)
	check(strings.Replace(normal, "ms=160", "ms=0", 1), local, 400)
	v.control = true
	check(normal, local, 409) // No active viewer.
	v.viewer = make(chan []byte, 4)
	v.control = false
	check(normal, local, 409) // View-only.
	v.control = true
	s.approved = false
	check(normal, local, 403)
	s.approved = true
	check(strings.Replace(normal, "seq=80", "seq=21", 1), local, 409)
	check(strings.Replace(normal, "seq=80", "seq=84", 1), local, 409)
	v.fresh = time.Now().Add(-4 * time.Second)
	check(normal, local, 409)
	v.fresh = time.Now()
	v.needsKey = true
	check(normal, local, 409)
	v.needsKey = false
	got := make(chan [7]uint32, 1)
	go func() {
		var data [28]byte
		var args [7]uint32
		phone.SetReadDeadline(time.Now().Add(2 * time.Second))
		if _, err := io.ReadFull(phone, data[:]); err == nil {
			for i := range args {
				args[i] = binary.BigEndian.Uint32(data[4*i:])
			}
		}
		got <- args
	}()
	check(normal, local, 204)
	if args := <-got; args != [7]uint32{80, 1, 5020, 3500, 5020, 6000, 160} {
		t.Fatal(args)
	}
	v.lastAction = time.Time{}
	v.control = false
	check(normal, local, 409)
	s.left = true
	check(normal, local, 410)
	v.stop()
	v.stop()
}

func TestVideoRoute(t *testing.T) {
	s := &linkSession{id: "desktop", token: "phone"}
	b := bridge{current: s}
	w := httptest.NewRecorder()
	b.desktop(w, httptest.NewRequest("GET", "http://localhost/video.js", nil), "video.js", "localhost")
	if w.Code != 200 || w.Header().Get("Content-Type") != "text/javascript" || !strings.Contains(w.Body.String(), "VideoDecoder") {
		t.Fatal("missing WebCodecs viewer")
	}
	for _, tc := range []struct {
		token    string
		approved bool
		expected int
	}{
		{"wrong", true, 403}, {"phone", false, 403}, {"phone", true, 400},
	} {
		s.approved = tc.approved
		req := httptest.NewRequest("GET", "https://192.168.1.11/video", nil)
		req.Header.Set("Authorization", "Bearer "+tc.token)
		w := httptest.NewRecorder()
		s.mobile(w, req)
		if w.Code != tc.expected || s.stream != nil {
			t.Fatalf("rejected connection got %d", w.Code)
		}
	}
}
