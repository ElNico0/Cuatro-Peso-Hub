package main

import (
	"os"
	"path/filepath"
	"syscall"
	"unicode/utf16"
	"unsafe"
)

var nativeBundle = component{"ort-win-1.24.2.zip", nativeSource + "win-x64-directml.zip", "8d0fa5873b043905915f33c82033d32b4e1dd740d1379f34802be0c571e0434c", 15877768}
var cudaBundle = component{"ort-win-cuda12-1.24.2.zip", "https://github.com/microsoft/onnxruntime/releases/download/v1.24.2/onnxruntime-win-x64-gpu-1.24.2.zip", "4152b67ea67405cf642fdc484a4e24fb1d9bfda7a78dfd5f756c73812a40bdcd", 280855316}

func nativeBundleFor(mode string) (component, bool) {
	switch mode {
	case "cpu", "dml":
		return nativeBundle, true
	case "cuda":
		return cudaBundle, true
	default:
		return component{}, false
	}
}
func extraNativeParts() map[string]component {
	return map[string]component{"native-cuda": cudaBundle}
}
func nativePath(s string) []byte {
	p := utf16.Encode([]rune(s + "\x00"))
	return unsafe.Slice((*byte)(unsafe.Pointer(&p[0])), len(p)*2)
}
func nativeLoad(dir, mode string) (func(string) uintptr, error) {
	load := syscall.NewLazyDLL("kernel32.dll").NewProc("LoadLibraryExW")
	loadFile := func(name string) (uintptr, error) {
		p := utf(filepath.Join(dir, name))
		a, _, e := load.Call(uintptr(unsafe.Pointer(p)), 0, 0x900)
		if a == 0 {
			return 0, e
		}
		return a, nil
	}
	if mode == "dml" {
		if _, err := os.Stat(filepath.Join(dir, "DirectML.dll")); err == nil {
			if _, e := loadFile("DirectML.dll"); e != nil {
				return nil, e
			}
		}
	}
	h, e := loadFile("onnxruntime.dll")
	if e != nil {
		return nil, e
	}
	return func(key string) uintptr { f, _ := syscall.GetProcAddress(syscall.Handle(h), key); return f }, nil
}
func vendorName(id uint32) string {
	switch id {
	case 0x10de:
		return "nvidia"
	case 0x1002:
		return "amd"
	case 0x8086:
		return "intel"
	default:
		return ""
	}
}
func machineInfo() hardware {
	h := hardware{Native: nativeBundle.Size, Backends: []string{"cpu"}}
	var mem struct {
		Len, Load        uint32
		Total, Available uint64
		Rest             [5]uint64
	}
	mem.Len = uint32(unsafe.Sizeof(mem))
	syscall.NewLazyDLL("kernel32.dll").NewProc("GlobalMemoryStatusEx").Call(uintptr(unsafe.Pointer(&mem)))
	h.Free = int64(mem.Available)
	var buf [32768]uint16
	n, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 || n >= uintptr(len(buf)) {
		return h
	}
	sys := syscall.UTF16ToString(buf[:])
	create := syscall.NewLazyDLL(filepath.Join(sys, "dxgi.dll")).NewProc("CreateDXGIFactory")
	if create.Find() != nil {
		return h
	}
	iid := syscall.GUID{Data1: 0x7b7166ec, Data2: 0x21c7, Data3: 0x44ae, Data4: [8]byte{0xb2, 0x1a, 0xc9, 0xae, 0x32, 0x1a, 0xe3, 0x69}}
	type object struct{ vt *[11]uintptr }
	var factory *object
	result, _, _ := create.Call(uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&factory)))
	if int32(result) < 0 || factory == nil {
		return h
	}
	defer syscall.SyscallN(factory.vt[2], uintptr(unsafe.Pointer(factory)))
	hasNVIDIA := false
	for i := uintptr(0); i < 8; i++ {
		var adapter *object
		result, _, _ = syscall.SyscallN(factory.vt[7], uintptr(unsafe.Pointer(factory)), i, uintptr(unsafe.Pointer(&adapter)))
		if int32(result) < 0 || adapter == nil {
			break
		}
		var info struct {
			Name                            [128]uint16
			IDs                             [4]uint32
			Dedicated, System, Shared, Luid uint64
		}
		r2, _, _ := syscall.SyscallN(adapter.vt[8], uintptr(unsafe.Pointer(adapter)), uintptr(unsafe.Pointer(&info)))
		syscall.SyscallN(adapter.vt[2], uintptr(unsafe.Pointer(adapter)))
		if int32(r2) < 0 || info.IDs[0] == 0x1414 {
			continue
		}
		if info.IDs[0] == 0x10de {
			hasNVIDIA = true
		}
		if h.GPU == "" || int64(info.Dedicated) > h.VRAM {
			h.GPU = syscall.UTF16ToString(info.Name[:])
			h.VRAM = int64(info.Dedicated)
			h.Vendor = vendorName(info.IDs[0])
		}
	}
	if h.GPU != "" {
		h.Backends = append(h.Backends, "dml")
		if hasNVIDIA {
			h.Backends = append(h.Backends, "cuda")
		}
	}
	return h
}
