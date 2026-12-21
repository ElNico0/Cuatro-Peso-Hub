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

func TestHardwareRouting(t *testing.T) {
	h := hardware{WinBuild: 22621}
	h.addGPU(graphics{"Intel UHD", 256 << 20, 0x8086, 0})
	h.addGPU(graphics{"AMD Radeon RX 7600", 8 << 30, 0x1002, 1})
	if h.ROCm || h.CUDA || h.Adapter != 1 || h.VRAM != 8<<30 || len(h.GPUs) != 2 {
		t.Fatal(h)
	}
	h.addGPU(graphics{"NVIDIA GeForce RTX 4060", 8 << 30, 0x10de, 2})
	if !h.CUDA || h.ROCm {
		t.Fatal(h)
	}
	h.addGPU(graphics{"AMD Radeon RX 9070 XT", 16 << 30, 0x1002, 3})
	if !h.ROCm || h.Adapter != 3 {
		t.Fatal(h)
	}
	h = hardware{WinBuild: 19045}
	h.addGPU(graphics{"AMD Radeon RX 9070 XT", 16 << 30, 0x1002, 0})
	if h.ROCm {
		t.Fatal("Windows 10")
	}
}
func TestRuntimeManifest(t *testing.T) {
	for _, set := range [][]component{commonWheels, cudaWheels, amdWheels, vcSetup, {ultra, mega, nativeBundle}} {
		for _, c := range set {
			if !shaPattern.MatchString("sha256:"+c.Hash) || c.Size <= 0 || len(c.URL) < 9 || c.URL[:8] != "https://" {
				t.Fatal(c)
			}
		}
	}
}
