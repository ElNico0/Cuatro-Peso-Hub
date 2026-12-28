package main

import (
	"archive/zip"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIntegrated(t *testing.T) {
	base := t.TempDir()
	b := &botPanel{}
	s, e := b.command(context.Background(), base, "status")
	if e != nil || !s.Direct || !s.Locked || s.Ready {
		t.Fatal("a clean profile must require the bot token")
	}
	for _, q := range []exportRequest{{Token: "bad"}, {Token: strings.Repeat("X", 50), Channel: "bad"}, {Token: strings.Repeat("X", 50) + "\n!"}} {
		if _, err := directConfig(q); err == nil {
			t.Fatal("invalid input")
		}
	}
	q := exportRequest{Token: strings.Repeat("X", 50), Channel: "123456789012345678"}
	b.activation, e = directConfig(q)
	b.identity, _ = kitID(integrated(base))
	if e != nil || !b.coordinated(integrated(base)) {
		t.Fatal("channel")
	}
	data, _ := json.Marshal(s)
	if strings.Contains(string(data), q.Token) {
		t.Fatal("private data")
	}
	rt := filepath.Join(base, "codigo", "runtime")
	if e = os.MkdirAll(rt, 0700); e != nil {
		t.Fatal(e)
	}
	f, e := os.Create(filepath.Join(rt, "discord.zip"))
	if e != nil {
		t.Fatal(e)
	}
	z := zip.NewWriter(f)
	w, _ := z.Create("node_modules/../../outside")
	w.Write([]byte("bad"))
	z.Close()
	f.Close()
	if prepareIntegrated(base) == nil || botFile(base, "outside") {
		t.Fatal("escaped from bot directory")
	}
}
