package main

import (
	"archive/zip"
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestPrivateRuntime(t *testing.T) {
	root := t.TempDir()
	for _, tc := range []struct {
		file string
		ok   bool
	}{{"example/a.txt", true}, {"../other", false}, {"C:\\temp\\escape", false}} {
		path := filepath.Join(root, "p.zip")
		f, e := os.Create(path)
		if e != nil {
			t.Fatal(e)
		}
		z := zip.NewWriter(f)
		w, e := z.Create(tc.file)
		if e != nil {
			t.Fatal(e)
		}
		w.Write([]byte("demo"))
		z.Close()
		f.Close()
		e = unpackPackage(context.Background(), path, filepath.Join(root, "isolated"))
		if (e == nil) != tc.ok {
			t.Fatal(tc, e)
		}
	}
	for _, id := range []string{"cuda", "rocm"} {
		os.MkdirAll(motorDir(root, id), 0700)
		os.WriteFile(pythonPath(root, id), nil, 0600)
		os.WriteFile(filepath.Join(motorDir(root, id), "validado"), []byte(id), 0600)
	}
	a := newAI(root, "vocalia")
	a.command("remove", "cuda")
	if a.status.Installed["cuda"] || !a.status.Installed["rocm"] || !motorReady(root, "rocm") {
		t.Fatal(a.status)
	}
}
func TestSDKFiles(t *testing.T) {
	if p := os.Getenv("HUB_SDK_TEST"); p != "" {
		if err := unpackSDK(p, t.TempDir()); err != nil {
			t.Fatal(err)
		}
	}
}
