package main

import (
	"encoding/json"
	"io"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func tryEnlaceUpload(s *linkSession, phone bool, content io.Reader, length int64) int {
	w := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/put?name=audio.flac", content)
	r.ContentLength = length
	s.put(w, r, phone)
	return w.Code
}

func TestEnlaceSharedQuota(t *testing.T) {
	// The fixture accounts for previous transfers without using 10 GiB on disk.
	const budget int64 = 10 << 30
	s := &linkSession{dir: t.TempDir(), reserved: 2 << 30}
	check := func(phone bool, data string, length int64, status int) {
		t.Helper()
		if got := tryEnlaceUpload(s, phone, strings.NewReader(data), length); got != status {
			t.Fatalf("got %d want %d", got, status)
		}
	}
	check(true, "abc", 3, 204)
	check(false, "def", 3, 204)
	if s.reserved != (2<<30)+6 {
		t.Fatal(s.reserved)
	}
	check(true, "", (10<<30)+1, 413)
	s.reserved = budget - 3
	check(false, "abcd", 4, 413)
	check(true, "abcd", -1, 413)
	check(false, "a", 3, 400)
	entries, err := os.ReadDir(s.dir)
	if err != nil || len(entries) != 2 || s.reserved != budget-3 || s.slotsUsed() != 2 {
		t.Fatal("incomplete transfer wasn't released", err)
	}
	check(true, "abc", -1, 204)
	for _, phone := range []bool{false, true} {
		check(phone, "x", 1, 413)
	}
	if s.reserved != budget {
		t.Fatal(s.reserved)
	}
	w := httptest.NewRecorder()
	s.remove(w, s.files[2].ID)
	if w.Code != 204 || s.reserved != budget-3 {
		t.Fatal("space not reclaimed")
	}
	check(false, "a", -1, 204)
	if s.reserved != budget-2 {
		t.Fatal("unused reservation not reclaimed")
	}
	check(true, "bc", 2, 204)
}

func TestEnlaceInFlight(t *testing.T) {
	for _, tc := range []struct {
		name   string
		stored int64
		files  int
		want   int
	}{
		{"last bytes", (10 << 30) - 3, 0, 413},
		{"last slot", 0, 99, 413},
		{"enough space", (10 << 30) - 4, 98, 204},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &linkSession{dir: t.TempDir(), id: "desktop", files: make([]linkFile, tc.files), reserved: tc.stored, approved: true}
			input, writer := io.Pipe()
			defer writer.Close()
			done := make(chan int, 1)
			go func() { defer input.Close(); done <- tryEnlaceUpload(s, true, input, 3) }()
			// Writing the first byte waits for the other sender to hold its reservation.
			if _, err := writer.Write([]byte("a")); err != nil {
				t.Fatal(err)
			}
			w := httptest.NewRecorder()
			req := httptest.NewRequest("POST", "http://localhost/status?session=desktop", nil)
			req.Header.Set("Origin", "http://localhost")
			b := &bridge{current: s}
			b.desktop(w, req, "status", "localhost")
			var limits struct {
				MaxBytes, MaxFileBytes, Reserved int64
				MaxFiles, SlotsUsed              int
			}
			if json.Unmarshal(w.Body.Bytes(), &limits) != nil || limits.MaxBytes != 10<<30 || limits.MaxFileBytes != 10<<30 || limits.MaxFiles != 100 || limits.Reserved != tc.stored+3 || limits.SlotsUsed != tc.files+1 {
				t.Fatalf("wrong quota: %+v", limits)
			}
			if got := tryEnlaceUpload(s, false, strings.NewReader("b"), 1); got != tc.want {
				t.Fatalf("got %d want %d", got, tc.want)
			}
			if _, err := writer.Write([]byte("cd")); err != nil {
				t.Fatal(err)
			}
			writer.Close()
			if code := <-done; code != 204 {
				t.Fatal(code)
			}
			if s.slotsUsed() > 100 || s.reserved > 10<<30 || s.writing[0] || s.writing[1] {
				t.Fatal("limits not respected")
			}
		})
	}
}
