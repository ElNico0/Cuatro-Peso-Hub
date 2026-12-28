package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

var user32 = syscall.NewLazyDLL("user32.dll")
var owner uintptr

const title = "Cuatro Peso Hub"

func utf(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }
func showErr(s string) {
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(utf(s))), uintptr(unsafe.Pointer(utf(title))), 16)
}
func show(url string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	root := filepath.Dir(exe)
	engine := filepath.Join(root, "motor", "Cuatro Peso Hub.exe")
	for _, f := range []string{engine, filepath.Join(root, "motor", "resources", "app", "main.js"), filepath.Join(root, "motor", "resources", "app", "package.json")} {
		if _, err := os.Stat(f); err != nil {
			return errors.New("Falta el motor de la interfaz. Extrae todo el ZIP en una carpeta nueva.")
		}
	}
	cmd := exec.Command(engine)
	cmd.Dir = filepath.Dir(engine)
	// Pass the single-use local address to the window without command-line arguments.
	for _, env := range os.Environ() {
		key, _, _ := strings.Cut(env, "=")
		switch strings.ToUpper(key) {
		case "ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "NODE_PATH", "CUATRO_PESO_START":
			continue
		}
		cmd.Env = append(cmd.Env, env)
	}
	cmd.Env = append(cmd.Env, "CUATRO_PESO_START="+url)
	if err := cmd.Run(); err != nil {
		return errors.New("El motor del Hub se cerró con un error. Revisa la carpeta motor. " + err.Error())
	}
	return nil
}
func openLocal(path string) error {
	if _, e := os.Stat(path); e != nil {
		return errors.New("No se encuentra el archivo o carpeta")
	}
	if strings.EqualFold(filepath.Ext(path), ".exe") {
		cmd := exec.Command(path)
		cmd.Dir = filepath.Dir(path)
		if err := cmd.Start(); err != nil {
			return err
		}
		go cmd.Wait()
		return nil
	}
	ret, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(owner, 0, uintptr(unsafe.Pointer(utf(path))), 0, uintptr(unsafe.Pointer(utf(filepath.Dir(path)))), 1)
	if ret <= 32 {
		return errors.New("Windows no pudo abrir el archivo. Revisa su ubicación y la aplicación predeterminada")
	}
	return nil
}

// OPENFILENAMEW del selector de archivos de Windows.
type openFileName struct {
	Size                           uint32
	Owner, Instance                uintptr
	Filter, Custom                 *uint16
	MaxCustom, Index               uint32
	File                           *uint16
	MaxFile                        uint32
	FileTitle                      *uint16
	MaxTitle                       uint32
	InitialDir, Title              *uint16
	Flags                          uint32
	Offset, Extension              uint16
	DefaultExt                     *uint16
	Data, Hook, Template, Reserved uintptr
	Reserved2, FlagsEx             uint32
}

func chooseFile() (string, error) {
	return chooseFrom("Añadir aplicación", "Aplicaciones", "*.exe;*.html;*.htm")
}
func chooseVideo() (string, error) {
	return chooseFrom("Añadir video a Cinema", "Videos", "*.mp4;*.webm;*.mkv;*.mov;*.avi;*.m4v;*.ts;*.mts;*.wmv;*.mpg;*.mpeg;*.flv")
}
func chooseFrom(title, label, extensions string) (string, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	var buffer [32768]uint16
	var filter []uint16
	for _, s := range []string{label, extensions, ""} {
		t, _ := syscall.UTF16FromString(s)
		filter = append(filter, t...)
	}
	of := openFileName{Owner: owner, Filter: &filter[0], Index: 1, File: &buffer[0], MaxFile: uint32(len(buffer)), Title: utf(title), Flags: 0x80000 | 0x1000 | 0x800 | 8 | 4}
	of.Size = uint32(unsafe.Sizeof(of))
	dll := syscall.NewLazyDLL("comdlg32.dll")
	ok, _, _ := dll.NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&of)))
	if ok == 0 {
		if code, _, _ := dll.NewProc("CommDlgExtendedError").Call(); code != 0 {
			return "", errors.New("No se pudo abrir el selector. Pega la ruta del archivo")
		}
		return "", nil
	}
	return syscall.UTF16ToString(buffer[:]), nil
}
