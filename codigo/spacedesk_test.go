package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDeskEndpoints(t *testing.T) {
	b := &bridge{}
	const origin = "http://localhost"
	call := func(method, action, from, confirm string, expected int) []byte {
		t.Helper()
		path := "spacedesk/" + action
		r := httptest.NewRequest(method, origin+"/"+path, nil)
		r.Header.Set("Origin", from)
		r.Header.Set("X-Hub-Confirm", confirm)
		w := httptest.NewRecorder()
		b.desktop(w, r, path, "localhost")
		if w.Code != expected {
			t.Fatalf("%s %s status %d, want %d", method, action, w.Code, expected)
		}
		return w.Body.Bytes()
	}
	s := &linkSession{approved: true, token: "phone"}
	for _, action := range []string{"install", "remove", "extend"} {
		call("POST", action, "https://other.example", action, 403)
		call("GET", action, origin, action, 403)
		call("POST", action, origin, "", 403)
		call("POST", action, origin, "different", 403)
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "https://localhost/spacedesk/"+action, nil)
		r.Header.Set("Authorization", "Bearer phone")
		r.Header.Set("X-Hub-Confirm", action)
		s.mobile(w, r)
		if w.Code != 404 {
			t.Fatalf("mobile %s got %d", action, w.Code)
		}
	}
	call("POST", "unexpected", origin, "", 404)
	call("POST", "cancel", origin, "", 409)
	var v struct {
		Version string
		Bytes   int64
		System  map[string]any
	}
	if err := json.Unmarshal(call("POST", "status", origin, "", 200), &v); err != nil || v.Version != sdPackage || v.Bytes != sdBytes || v.System["productCode"] != nil || v.System["consolePath"] != nil {
		t.Fatal("status", err, v)
	}
	var qr struct{ QR string }
	if err := json.Unmarshal(call("POST", "qr", origin, "", 200), &qr); err != nil {
		t.Fatal(err)
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(qr.QR, "data:image/png;base64,"))
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || img.Width != 320 || img.Height != 320 {
		t.Fatal("QR", err)
	}
}

func TestDeskInstallGuards(t *testing.T) {
	m := deskManager{}
	if m.begin("install", deskSystem{}) == nil {
		t.Fatal("unsupported system")
	}
	if m.begin("install", deskSystem{Available: true, Installed: true}) == nil {
		t.Fatal("duplicate installation")
	}
	if m.begin("remove", deskSystem{Available: true, Installed: true}) == nil {
		t.Fatal("unknown product")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	m.job.Phase = "download"
	m.cancel = cancel
	if m.begin("install", deskSystem{Available: true}) == nil {
		t.Fatal("concurrent job")
	}
	if m.abort() != nil || ctx.Err() != context.Canceled {
		t.Fatal("cannot cancel")
	}
	m.finish("", ctx.Err())
	if m.abort() == nil || m.snapshot().Phase != "done" {
		t.Fatal("stale download")
	}
}

func deskTestClient(t *testing.T, code int, length int64, body []byte) *http.Client {
	return &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		if r.URL.String() != sdURL || r.Method != "GET" || r.Header.Get("Accept-Encoding") != "identity" {
			t.Fatal("unexpected request", r)
		}
		return &http.Response{StatusCode: code, ContentLength: length, Body: io.NopCloser(bytes.NewReader(body))}, nil
	})}
}
func TestDeskDiscardInvalid(t *testing.T) {
	for _, tc := range []struct {
		name         string
		code         int
		length, size int64
	}{
		{"wrong-size", 200, 123, 123}, {"redirect", 302, -1, 0}, {"truncated", 200, -1, 123},
		{"altered", 200, sdBytes, sdBytes}, {"oversized", 200, -1, sdBytes + 1024},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "test.msi")
			client := deskTestClient(t, tc.code, tc.length, make([]byte, tc.size))
			if downloadDesk(context.Background(), client, path, func(int64) {}) == nil {
				t.Fatal("accepted invalid content")
			}
			if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
				t.Fatal("left temporary file")
			}
		})
	}
}
func TestDeskPinned(t *testing.T) {
	src := os.Getenv("HUB_TEST_SPACEDESK_MSI")
	if src == "" {
		t.Skip("optional local copy of official spacedesk MSI")
	}
	data, err := os.ReadFile(src)
	if err != nil {
		t.Fatal(err)
	}
	client := deskTestClient(t, 200, int64(len(data)), data)
	dest := filepath.Join(t.TempDir(), "test.msi")
	var last int64
	if err := downloadDesk(context.Background(), client, dest, func(n int64) {
		if n < last || n > sdBytes {
			t.Fatal(n)
		}
		last = n
	}); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(dest)
	if err != nil || last != sdBytes || !bytes.Equal(got, data) {
		t.Fatal(err, last)
	}
}
