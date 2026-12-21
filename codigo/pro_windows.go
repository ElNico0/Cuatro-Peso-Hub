package main

import (
	"fmt"
	"os"
	"os/exec"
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
			return nil, fmt.Errorf("No se pudo cargar %s. Comprueba Visual C++ x64 en Motores y dependencias. %w", name, e)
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
	h.RAM = int64(mem.Total)
	var ver struct {
		Size, Major, Minor, Build uint32
		Rest                      [300]byte
	}
	ver.Size = 276
	if r, _, _ := syscall.NewLazyDLL("ntdll.dll").NewProc("RtlGetVersion").Call(uintptr(unsafe.Pointer(&ver))); r == 0 {
		h.WinBuild = ver.Build
	}
	var buf [32768]uint16
	n, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 || n >= uintptr(len(buf)) {
		return h
	}
	sys := syscall.UTF16ToString(buf[:])
	h.VC = true
	for _, name := range []string{"vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "msvcp140_1.dll"} {
		if _, e := os.Stat(filepath.Join(sys, name)); e != nil {
			h.VC = false
		}
	}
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
	for idx := 0; idx < 32; idx++ {
		adapter = nil
		result, _, _ = syscall.SyscallN(factory.vt[7], uintptr(unsafe.Pointer(factory)), uintptr(idx), uintptr(unsafe.Pointer(&adapter)))
		if int32(result) < 0 || adapter == nil {
			break
		}
		defer syscall.SyscallN(adapter.vt[2], uintptr(unsafe.Pointer(adapter)))
		var info struct {
			Name                            [128]uint16
			IDs                             [4]uint32
			Dedicated, System, Shared, Luid uint64
		}
		result, _, _ = syscall.SyscallN(adapter.vt[8], uintptr(unsafe.Pointer(adapter)), uintptr(unsafe.Pointer(&info)))
		if int32(result) >= 0 && info.IDs[0] != 0x1414 {
			h.addGPU(graphics{syscall.UTF16ToString(info.Name[:]), int64(info.Dedicated), info.IDs[0], idx})
		}
	}
	return h
}

func background(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }

// The Microsoft installer has its own interactive confirmation and UAC prompt.
func requestVC(path string) error {
	var info struct {
		Size, Mask               uint32
		Window                   uintptr
		Verb, File, Arg, Dir     *uint16
		Show                     int32
		Inst, IDList, Class, Key uintptr
		HotKey                   uint32
		Icon, Process            uintptr
	}
	info.Size = uint32(unsafe.Sizeof(info))
	info.Mask = 0x40 | 0x100
	info.File = utf(path)
	info.Show = 1
	ok, _, e := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteExW").Call(uintptr(unsafe.Pointer(&info)))
	if ok == 0 {
		return e
	}
	if info.Process != 0 {
		defer syscall.CloseHandle(syscall.Handle(info.Process))
		syscall.WaitForSingleObject(syscall.Handle(info.Process), syscall.INFINITE)
	}
	if !machineInfo().VC {
		return syscall.ERROR_MOD_NOT_FOUND
	}
	return nil
}
