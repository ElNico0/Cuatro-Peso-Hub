package main

import (
	"bytes"
	"net/http/httptest"
	"testing"
)

func TestProHardware(t *testing.T) {
	hw := machineInfo()
	if hw.Native <= 0 || hw.VRAM < 0 || hw.Free < 0 {
		t.Fatal(hw)
	}
}
func TestProEndpoint(t *testing.T) {
	a := newAI(t.TempDir(), "vocalia")
	for _, tc := range []struct {
		mode, origin string
		size, want   int
	}{
		{"info", "http://localhost", 0, 200}, {"info", "https://invalid.test", 0, 400},
		{"cpu", "http://localhost", 1, 400}, {"cpu", "http://localhost", planes + 8*blockSize, 409},
		{"stop", "http://localhost", 0, 204},
	} {
		r := httptest.NewRequest("POST", "http://localhost/engine?mode="+tc.mode, bytes.NewReader(make([]byte, tc.size)))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/octet-stream")
		w := httptest.NewRecorder()
		a.handle(w, r, "professional", "localhost")
		if w.Code != tc.want {
			t.Fatalf("%s: %d", tc.mode, w.Code)
		}
	}
}
