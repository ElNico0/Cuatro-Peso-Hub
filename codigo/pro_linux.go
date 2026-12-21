package main

import (
	"fmt"
	"github.com/ebitengine/purego"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

var nativeBundle = component{"ort-linux-1.24.2.zip", nativeSource + "linux-x64-cpu.zip", "935bcfe2a545ab5ce9ae528fd2a1d5076faf32decdae5ddbe815e45999fb47da", 8093658}
var nativeFiles = []string{"libonnxruntime.so.1.24.2"}

func nativePath(s string) []byte { return []byte(s + "\x00") }
func nativeLoad(dir string) (func(string) uintptr, error) {
	h, e := purego.Dlopen(filepath.Join(dir, nativeFiles[0]), purego.RTLD_NOW|purego.RTLD_LOCAL)
	return func(key string) uintptr { f, _ := purego.Dlsym(h, key); return f }, e
}
func machineInfo() hardware {
	h := hardware{Native: nativeBundle.Size}
	b, _ := os.ReadFile("/proc/meminfo")
	for _, line := range strings.Split(string(b), "\n") {
		var kb int64
		if _, e := fmt.Sscanf(line, "MemTotal: %d kB", &kb); e == nil {
			h.RAM = kb * 1024
		}
		if _, e := fmt.Sscanf(line, "MemAvailable: %d kB", &kb); e == nil {
			h.Free = kb * 1024
		}
	}
	return h
}
func background(cmd *exec.Cmd)    {}
func requestVC(path string) error { return fmt.Errorf("Solo en Windows") }
