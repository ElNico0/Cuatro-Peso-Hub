package main

import (
	"errors"
	"runtime"
	"syscall"
	"unsafe"
)

const rememberSupported = true

type hostBlob struct {
	Size uint32
	Data *byte
}

func protectHost(value []byte, encrypt bool) ([]byte, error) {
	if len(value) == 0 {
		return nil, errors.New("No hay datos.")
	}
	dll := syscall.NewLazyDLL("crypt32.dll")
	proc := "CryptProtectData"
	if !encrypt {
		proc = "CryptUnprotectData"
	}
	in := hostBlob{uint32(len(value)), &value[0]}
	var out hostBlob
	ok, _, e := dll.NewProc(proc).Call(uintptr(unsafe.Pointer(&in)), 0, 0, 0, 0, 1, uintptr(unsafe.Pointer(&out)))
	runtime.KeepAlive(value)
	if ok == 0 {
		return nil, e
	}
	defer syscall.NewLazyDLL("kernel32.dll").NewProc("LocalFree").Call(uintptr(unsafe.Pointer(out.Data)))
	b := unsafe.Slice(out.Data, out.Size)
	result := append([]byte(nil), b...)
	clear(b)
	return result, nil
}
