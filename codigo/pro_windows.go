package main

import (
	"path/filepath"
	"syscall"
	"unicode/utf16"
	"unsafe"
)

var nativeBundle = component{"ort-win-1.24.2.zip", nativeSource + "win-x64-directml.zip", "8d0fa5873b043905915f33c82033d32b4e1dd740d1379f34802be0c571e0434c", 15877768}
var nativeFiles = []string{"DirectML.dll", "onnxruntime.dll"}

func nativePath(s string) []byte {
	p := utf16.Encode([]rune(s + "\x00"))
	return unsafe.Slice((*byte)(unsafe.Pointer(&p[0])), len(p)*2)
}
func nativeLoad(dir string) (func(string) uintptr, error) {
	load := syscall.NewLazyDLL("kernel32.dll").NewProc("LoadLibraryExW")
	var h uintptr
	for _, name := range nativeFiles {
		p := utf(filepath.Join(dir, name))
		a, _, e := load.Call(uintptr(unsafe.Pointer(p)), 0, 0x900)
		if a == 0 {
			return nil, e
		}
		h = a
	}
	return func(key string) uintptr { f, _ := syscall.GetProcAddress(syscall.Handle(h), key); return f }, nil
}
func machineInfo() hardware {
	h := hardware{Native: nativeBundle.Size}
	var mem struct {
		Len, Load        uint32
		Total, Available uint64
		Rest             [5]uint64
	}
	mem.Len = uint32(unsafe.Sizeof(mem))
	syscall.NewLazyDLL("kernel32.dll").NewProc("GlobalMemoryStatusEx").Call(uintptr(unsafe.Pointer(&mem)))
	h.Free = int64(mem.Available)
	// DXGI adapter 0 is also the default DirectML adapter.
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
	var factory, adapter *object
	result, _, _ := create.Call(uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&factory)))
	if int32(result) < 0 || factory == nil {
		return h
	}
	defer syscall.SyscallN(factory.vt[2], uintptr(unsafe.Pointer(factory)))
	result, _, _ = syscall.SyscallN(factory.vt[7], uintptr(unsafe.Pointer(factory)), 0, uintptr(unsafe.Pointer(&adapter)))
	if int32(result) < 0 || adapter == nil {
		return h
	}
	defer syscall.SyscallN(adapter.vt[2], uintptr(unsafe.Pointer(adapter)))
	var info struct {
		Name                            [128]uint16
		IDs                             [4]uint32
		Dedicated, System, Shared, Luid uint64
	}
	result, _, _ = syscall.SyscallN(adapter.vt[8], uintptr(unsafe.Pointer(adapter)), uintptr(unsafe.Pointer(&info)))
	if int32(result) >= 0 && info.IDs[0] != 0x1414 {
		h.GPU = syscall.UTF16ToString(info.Name[:])
		h.VRAM = int64(info.Dedicated)
	}
	return h
}
