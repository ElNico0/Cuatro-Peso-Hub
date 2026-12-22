package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/jpeg"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

func TestEnlace(t *testing.T) {
	dir := t.TempDir()
	s := &linkSession{created: time.Now(), desk: time.Now(), id: "desk", invite: "invite", dir: dir}
	b := bridge{current: s}
	call := func(mobile bool, method, route, token string, data []byte, status int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		if mobile {
			r := httptest.NewRequest(method, "https://192.168.1.2/"+route, bytes.NewReader(data))
			r.Header.Set("Authorization", "Bearer "+token)
			s.mobile(w, r)
		} else {
			r := httptest.NewRequest(method, "http://localhost/"+route, bytes.NewReader(data))
			r.Header.Set("Origin", "http://localhost")
			q := r.URL.Query()
			q.Set("session", token)
			r.URL.RawQuery = q.Encode()
			b.desktop(w, r, strings.TrimPrefix(r.URL.Path, "/"), "localhost")
		}
		if w.Code != status {
			t.Fatalf("%s got %d want %d", route, w.Code, status)
		}
		return w
	}
	call(true, "POST", "pair", "bad", nil, 403)
	s.created = time.Now().Add(-4 * time.Minute)
	call(true, "POST", "pair", "invite", nil, 403)
	s.created = time.Now()
	pair := call(true, "POST", "pair?name=Android", "invite", nil, 200)
	var p map[string]string
	if json.Unmarshal(pair.Body.Bytes(), &p) != nil || len(p["code"]) != 6 || len(p["token"]) < 26 {
		t.Fatal("invalid pairing")
	}
	token := p["token"]
	call(true, "POST", "pair", "invite", nil, 403)
	call(true, "POST", "put?name=a", "invalid", nil, 403)
	call(true, "POST", "put?name=a", token, nil, 403)
	call(false, "POST", "accept?code=x", "desk", nil, 409)
	call(false, "POST", "accept?code="+p["code"], "desk", nil, 204)
	call(true, "GET", "api", token, nil, 404)
	call(false, "POST", "status", "wrong", nil, 410)
	song := []byte("audio local")
	call(false, "POST", "put?name="+url.QueryEscape("música.mp3"), "desk", song, 204)
	call(true, "POST", "put?name="+url.QueryEscape("../nombre.mp3"), token, song, 204)
	if len(s.files) != 2 || strings.Contains(s.files[1].Name, "/") {
		t.Fatal("unsafe name")
	}
	if !bytes.Equal(call(true, "GET", "file?id="+s.files[0].ID, token, nil, 200).Body.Bytes(), song) {
		t.Fatal("phone")
	}
	if !bytes.Equal(call(false, "GET", "file?id="+s.files[1].ID, "desk", nil, 200).Body.Bytes(), song) {
		t.Fatal("desktop")
	}
	call(true, "GET", "file?id="+s.files[1].ID, token, nil, 404)
	call(true, "POST", "frame", token, song, 400)
	var buf bytes.Buffer
	jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 10, 10)), nil)
	call(true, "POST", "frame", token, buf.Bytes(), 204)
	if !bytes.Equal(call(false, "GET", "frame", "desk", nil, 200).Body.Bytes(), buf.Bytes()) {
		t.Fatal("frame")
	}
	call(false, "GET", "frame?since=1", "desk", nil, 204)
	call(true, "POST", "pause", token, nil, 204)
	call(false, "GET", "frame", "desk", nil, 204)
	for len(s.files) > 0 {
		call(false, "POST", "remove?id="+s.files[0].ID, "desk", nil, 204)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 0 || s.reserved != 0 {
		t.Fatal("cleanup")
	}
	call(true, "POST", "bye", token, nil, 204)
	call(true, "GET", "status", token, nil, 403)
}
