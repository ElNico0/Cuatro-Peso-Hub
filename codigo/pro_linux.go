package main

import (
	"fmt"
	"github.com/ebitengine/purego"
	"os"
	"path/filepath"
	"strings"
)

var nativeBundle = component{"ort-linux-1.24.2.zip", nativeSource + "linux-x64-cpu.zip", "935bcfe2a545ab5ce9ae528fd2a1d5076faf32decdae5ddbe815e45999fb47da", 8093658}
var cudaBundle = component{"ort-linux-cuda12-1.24.2.zip", nativeSource + "linux-x64-cuda12.zip", "8c3bf32ec93d87085253a3ccf1ef96d93ea22c547802705b5b3addc7d3a2a988", 205347957}
var rocmBundle = component{"ort-linux-migraphx-1.24.2.zip", nativeSource + "linux-x64-migraphx.zip", "f03788631da52c9c0aeadd58b04056d512474fcee8a8c8e8da8479cdf26adae6", 9866383}

func nativeBundleFor(mode string) (component, bool) {
	switch mode {
	case "cpu":
		return nativeBundle, true
	case "cuda":
		return cudaBundle, true
	case "rocm":
		return rocmBundle, true
	default:
		return component{}, false
	}
}
func extraNativeParts() map[string]component {
	return map[string]component{
		"native-cuda": cudaBundle,
		"native-rocm": rocmBundle,
	}
}
func nativePath(s string) []byte { return []byte(s + "\x00") }
func nativeLoad(dir, _ string) (func(string) uintptr, error) {
	h, e := purego.Dlopen(filepath.Join(dir, "libonnxruntime.so.1.24.2"), purego.RTLD_NOW|purego.RTLD_LOCAL)
	return func(key string) uintptr { f, _ := purego.Dlsym(h, key); return f }, e
}
func machineInfo() hardware {
	h := hardware{Native: nativeBundle.Size, Backends: []string{"cpu"}}
	b, _ := os.ReadFile("/proc/meminfo")
	for _, line := range strings.Split(string(b), "\n") {
		var kb int64
		if _, e := fmt.Sscanf(line, "MemAvailable: %d kB", &kb); e == nil {
			h.Free = kb * 1024
		}
	}
	cards, _ := filepath.Glob("/sys/class/drm/card*/device/vendor")
	hasNVIDIA, hasAMD := false, false
	for _, path := range cards {
		raw, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		v := strings.ToLower(strings.TrimSpace(string(raw)))
		if v == "0x10de" {
			hasNVIDIA = true
			if h.GPU == "" {
				h.GPU = "GPU NVIDIA"
				h.Vendor = "nvidia"
			}
		} else if v == "0x1002" {
			hasAMD = true
			if h.GPU == "" {
				h.GPU = "GPU AMD"
				h.Vendor = "amd"
			}
		}
	}
	if hasNVIDIA {
		h.Backends = append(h.Backends, "cuda")
	}
	if hasAMD {
		h.Backends = append(h.Backends, "rocm")
	}
	return h
}
