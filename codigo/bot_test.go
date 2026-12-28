package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSharedBot(t *testing.T) {
	base := t.TempDir()
	f := filepath.Join(base, "grupo.json")
	for _, bad := range []string{"http://grupo.example", "https://grupo.example/token", "https://key@host.example", "https://host.example?private=x"} {
		os.WriteFile(f, []byte(`{"url":"`+bad+`"}`), 0600)
		if _, err := groupAddress(base); err == nil {
			t.Fatal("invalid address", bad)
		}
	}
	os.WriteFile(f, []byte(`{"url":"https://grupo.example/"}`), 0600)
	addr, e := groupAddress(base)
	if e != nil || addr != "https://grupo.example" {
		t.Fatal(addr, e)
	}
	calls, code := 0, 200
	client := *groupHTTP
	client.Transport = transport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.Method != "POST" || r.URL.Host != "grupo.example" || r.Header.Get("X-Cuatro-Peso") != "13" || r.Header.Get("Authorization") != "" {
			t.Fatal("unexpected request")
		}
		h := http.Header{}
		h.Set("Location", "https://elsewhere.invalid/")
		return &http.Response{StatusCode: code, Header: h, Body: io.NopCloser(strings.NewReader(`{"Phase":"online","Cinema":"idle","Group":true}`))}, nil
	})
	for _, op := range []string{"stop", "cinema-off", "guest", "invite", "../"} {
		if _, e := groupCommand(context.Background(), &client, addr, op); e == nil {
			t.Fatal(op)
		}
	}
	if calls != 0 {
		t.Fatal(calls)
	}
	for _, op := range []string{"start", "cinema", "status"} {
		if v, e := groupCommand(context.Background(), &client, addr, op); e != nil || !v.Ready || v.Phase != "online" {
			t.Fatal(op)
		}
	}
	code = 302
	if _, e = groupCommand(context.Background(), &client, addr, "start"); e == nil || calls != 4 {
		t.Fatal("redirection")
	}
}
func TestBotPrivate(t *testing.T) {
	b := &botPanel{}
	defer b.shutdown()
	base := t.TempDir()
	for _, tc := range []struct {
		method, op, origin, header string
		code                       int
	}{
		{"GET", "servidor/arranque.cjs", "", "", 404}, {"GET", "start", "", "", 404},
		{"POST", "start", "https://bad.invalid", "start", 403}, {"POST", "cinema", "http://localhost", "", 403},
		{"POST", "guest", "http://localhost", "guest", 404}, {"POST", "invite", "http://localhost", "invite", 404},
		{"POST", "status", "http://localhost", "status", 200}, {"POST", "close", "http://localhost", "close", 200},
	} {
		r := httptest.NewRequest(tc.method, "http://localhost/"+tc.op, nil)
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("X-Hub-Bot", tc.header)
		w := httptest.NewRecorder()
		b.handle(w, r, tc.op, "localhost", base)
		if w.Code != tc.code {
			t.Fatal(tc.op, w.Code)
		}
	}
}
func TestBotScan(t *testing.T) {
	h := fixture(t)
	for _, dir := range []string{"apps", "codigo"} {
		d := filepath.Join(h.dir, dir, "cuatro-bot")
		if err := os.MkdirAll(d, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(d, "app.json"), []byte(`{"name":"Bot","entry":"old.exe"}`), 0600); err != nil {
			t.Fatal(err)
		}
	}
	legacy := filepath.Join(h.dir, "codigo", "cinema")
	if err := os.MkdirAll(legacy, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "app.json"), []byte(`{"name":"Cinema","entry":"hub:cinema"}`), 0600); err != nil {
		t.Fatal(err)
	}
	h.Favorites = map[string]bool{"cinema": true}
	h.Recent = map[string]int64{"cuatro-bot": 10, "cinema": 20}
	if err := h.scan(); err != nil || len(h.Apps) != 1 || !h.Apps[0].Internal || h.Apps[0].Entry != "hub:cuatro-bot" || len(h.Warnings) > 0 {
		t.Fatal(err, h.Apps)
	}
	if builtin("cinema") || !h.Favorites["cuatro-bot"] || h.Recent["cuatro-bot"] != 20 || len(h.Recent) != 1 || len(h.Favorites) != 1 {
		t.Fatal("legacy Cinema entry not migrated")
	}
	for _, path := range []string{"index.js", "archivos/config.local.json", "archivos/onedrive.conf", "archivos/web/vendor.js"} {
		if _, err := assets.ReadFile("cuatro-bot/servidor/" + path); err == nil {
			t.Fatal("unexpected private file", path)
		}
	}
}
