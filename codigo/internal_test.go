package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSession(t *testing.T) {
	h := fixture(t)
	server := session(handler(h, "localhost", "/hub/"), "localhost", "/hub/", "/start")
	var auth *http.Cookie
	check := func(path string, frame bool, code int) {
		t.Helper()
		req := httptest.NewRequest("GET", "http://localhost"+path, nil)
		if auth != nil {
			req.AddCookie(auth)
		}
		if frame {
			req.Header.Set("Sec-Fetch-Dest", "iframe")
		}
		w := httptest.NewRecorder()
		server.ServeHTTP(w, req)
		if w.Code != code {
			t.Fatalf("%s got %d want %d", path, w.Code, code)
		}
		if code == 302 {
			auth = w.Result().Cookies()[0]
		}
	}
	check("/hub/", false, 404)
	check("/start", false, 302)
	check("/start", false, 404)
	check("/hub/", false, 200)
	for _, name := range []string{"cuatro-bot", "enlace", "vocalia", "remova", "melodia", "pixora", "dialogos", "subtoma"} {
		path := "/hub/tool/" + name + "/"
		check(path, false, 404)
		check(path, true, 200)
	}
}
