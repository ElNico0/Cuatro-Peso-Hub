package main

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

// Values from the signed x64 Windows DRIVER MSI, not the Windows Viewer.
const (
	sdUpgrade = "{3CBC4D7B-B6A4-4107-BB9E-66EDFF3909B0}"
	sdConsole = "{DC541A2A-01B0-4FB9-BD17-FF5BA961FEA3}"
)

func sdSystemFile(name string) string {
	var buf [32768]uint16
	n, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 || n >= uintptr(len(buf)) {
		return ""
	}
	return filepath.Join(syscall.UTF16ToString(buf[:n]), name)
}

var sdMSI = syscall.NewLazyDLL(sdSystemFile("msi.dll"))
var sdSCM = syscall.NewLazyDLL(sdSystemFile("advapi32.dll"))

func sdProperty(id, key string) string {
	var buf [512]uint16
	size := uint32(len(buf))
	rc, _, _ := sdMSI.NewProc("MsiGetProductInfoW").Call(uintptr(unsafe.Pointer(utf(id))), uintptr(unsafe.Pointer(utf(key))), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if rc != 0 {
		return ""
	}
	return syscall.UTF16ToString(buf[:])
}
func sdMSIProduct() (string, string, string) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	enum := sdMSI.NewProc("MsiEnumRelatedProductsW")
	getPath := sdMSI.NewProc("MsiGetComponentPathW")
	upgrade := utf(sdUpgrade)
	for i := uintptr(0); i < 32; i++ {
		var id [39]uint16
		rc, _, _ := enum.Call(uintptr(unsafe.Pointer(upgrade)), 0, i, uintptr(unsafe.Pointer(&id[0])))
		if rc != 0 {
			break
		}
		code := syscall.UTF16ToString(id[:])
		if !strings.EqualFold(sdProperty(code, "InstalledProductName"), "spacedesk Windows DRIVER") ||
			!strings.EqualFold(sdProperty(code, "Publisher"), "datronicsoft Inc.") {
			continue
		}
		var path [32768]uint16
		size := uint32(len(path))
		state, _, _ := getPath.Call(uintptr(unsafe.Pointer(&id[0])), uintptr(unsafe.Pointer(utf(sdConsole))), uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&size)))
		console := ""
		if state == 3 {
			console = syscall.UTF16ToString(path[:])
		}
		return code, sdProperty(code, "VersionString"), console
	}
	return "", "", ""
}
func sdService() string {
	manager, _, _ := sdSCM.NewProc("OpenSCManagerW").Call(0, 0, 1) // SC_MANAGER_CONNECT
	if manager == 0 {
		return "unknown"
	}
	closeHandle := sdSCM.NewProc("CloseServiceHandle")
	defer closeHandle.Call(manager)
	service, _, err := sdSCM.NewProc("OpenServiceW").Call(manager, uintptr(unsafe.Pointer(utf("spacedeskService"))), 4)
	if service == 0 {
		if err == syscall.Errno(1060) {
			return "missing"
		}
		return "unknown"
	}
	defer closeHandle.Call(service)
	var status [7]uint32
	ok, _, _ := sdSCM.NewProc("QueryServiceStatus").Call(service, uintptr(unsafe.Pointer(&status[0])))
	if ok == 0 {
		return "unknown"
	}
	switch status[1] {
	case 4:
		return "running"
	case 1, 7:
		return "stopped"
	default:
		return "pending"
	}
}

// Never assume that an unrelated physical screen is the phone.
func sdScreenPresent(screens []secondDisplay) bool {
	if len(screens) == 0 {
		return false
	}
	enum := user32.NewProc("EnumDisplayDevicesW")
	for n := uintptr(0); n < 64; n++ {
		var d struct {
			Size    uint32
			Name    [32]uint16
			Label   [128]uint16
			Flags   uint32
			ID, Key [128]uint16
		}
		d.Size = uint32(unsafe.Sizeof(d))
		ok, _, _ := enum.Call(0, n, uintptr(unsafe.Pointer(&d)), 0)
		if ok == 0 {
			break
		}
		name := strings.TrimPrefix(syscall.UTF16ToString(d.Name[:]), "\\\\.\\")
		label := strings.ToLower(syscall.UTF16ToString(d.Label[:]) + " " + syscall.UTF16ToString(d.ID[:]))
		if d.Flags&1 == 0 || !strings.Contains(label, "spacedesk") {
			continue
		}
		for _, screen := range screens {
			if screen.Device == name {
				return true
			}
		}
	}
	return false
}
func inspectDesk() deskSystem {
	code, version, console := sdMSIProduct()
	service := sdService()
	if console == "" {
		pf := os.Getenv("ProgramFiles")
		if filepath.IsAbs(pf) {
			console = filepath.Join(pf, "datronicsoft", "spacedesk", "spacedeskConsole.exe")
		}
	}
	stat, err := os.Stat(console)
	hasConsole := err == nil && stat.Mode().IsRegular() && filepath.IsAbs(console) && strings.EqualFold(filepath.Base(console), "spacedeskConsole.exe")
	installed := code != "" || service == "running" || service == "stopped" || service == "pending"
	sys := deskSystem{Available: true, Installed: installed, Version: version, Service: service, Console: hasConsole && installed, CanRemove: code != "", productCode: code, consolePath: console, Screens: -1}
	if screens, e := extendedDisplays(); e == nil {
		sys.Screens = len(screens)
		sys.Identified = installed && sdScreenPresent(screens)
	}
	return sys
}

// Verify the signed file using Windows trust policy (WINTRUST_ACTION_GENERIC_VERIFY_V2).
func verifyDeskSignature(path string) bool {
	action := syscall.GUID{Data1: 0x00aac56b, Data2: 0xcd44, Data3: 0x11d0, Data4: [8]byte{0x8c, 0xc2, 0, 0xc0, 0x4f, 0xc2, 0x95, 0xee}}
	type fileInfo struct {
		Size         uint32
		Path         *uint16
		Handle       uintptr
		KnownSubject *syscall.GUID
	}
	file := fileInfo{Path: utf(path)}
	file.Size = uint32(unsafe.Sizeof(file))
	var data struct {
		Size                   uint32
		Policy, Client         uintptr
		UI, Revocation, Choice uint32
		File                   *fileInfo
		State                  uint32
		StateData, URL         uintptr
		Flags, UIContext       uint32
		Signatures             uintptr
	}
	data.Size = uint32(unsafe.Sizeof(data))
	data.UI = 2
	data.Choice = 1
	data.File = &file
	check := syscall.NewLazyDLL(sdSystemFile("wintrust.dll")).NewProc("WinVerifyTrust")
	if check.Find() != nil {
		return false
	}
	rc, _, _ := check.Call(^uintptr(0), uintptr(unsafe.Pointer(&action)), uintptr(unsafe.Pointer(&data)))
	runtime.KeepAlive(data)
	return rc == 0
}

func runDeskInstaller(install bool, target string) (string, error) {
	exe := sdSystemFile("msiexec.exe")
	if exe == "" {
		return "", errors.New("Windows Installer no está disponible.")
	}
	mode := "/x"
	if install {
		mode = "/i"
		// Recheck the pinned digest while denying writes and deletes until MSI exits.
		handle, err := syscall.CreateFile(utf(target), syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL, 0)
		if err != nil {
			return "", errors.New("Windows no pudo abrir el instalador verificado.")
		}
		f := os.NewFile(uintptr(handle), target)
		defer f.Close()
		hash := sha256.New()
		n, e := io.Copy(hash, io.LimitReader(f, sdBytes+1))
		if e != nil || n != sdBytes || fmt.Sprintf("%x", hash.Sum(nil)) != sdDigest {
			return "", errors.New("El archivo cambió antes de instalarlo. Descarga descartada.")
		}
	} else {
		// Resolve the product again. No paths, product codes or switches come from UI input.
		id, _, _ := sdMSIProduct()
		if id == "" || id != target {
			return "", errors.New("El controlador cambió. Vuelve a comprobar el estado.")
		}
	}
	cmd := exec.Command(exe, mode, target, "/norestart")
	cmd.Dir = filepath.Dir(exe)
	if err := cmd.Run(); err != nil {
		var exit *exec.ExitError
		if !errors.As(err, &exit) {
			return "", errors.New("No se pudo iniciar Windows Installer.")
		}
		switch exit.ExitCode() {
		case 1602:
			return "Operación cancelada en Windows.", nil
		case 1641, 3010:
			return "Windows requiere un reinicio para terminar. Guarda tu trabajo antes de reiniciar.", nil
		case 1618:
			return "", errors.New("Otra instalación está en curso. Espera a que termine.")
		default:
			return "", fmt.Errorf("Windows Installer devolvió el código %d. Revisa el asistente de spacedesk.", exit.ExitCode())
		}
	}
	if install {
		return "Asistente finalizado. Comprueba el estado del servicio y abre la consola.", nil
	}
	return "Desinstalación finalizada. Enlace y tus archivos se conservan.", nil
}
func deskAction(op string) error {
	var dest string
	switch op {
	case "console":
		s := inspectDesk()
		if !s.Console {
			return errors.New("No se encontró la consola. Búscala en Inicio o revisa la instalación.")
		}
		if !verifyDeskSignature(s.consolePath) {
			return errors.New("Windows no pudo verificar la firma de la consola. Revisa la instalación.")
		}
		dest = s.consolePath
	case "settings":
		dest = "ms-settings:display"
	case "apps":
		dest = "ms-settings:appsfeatures"
	case "play":
		dest = sdPlay
	case "website":
		dest = sdSite
	case "extend":
		// SDC_APPLY | SDC_TOPOLOGY_EXTEND. Only on an explicit user request.
		rc, _, _ := user32.NewProc("SetDisplayConfig").Call(0, 0, 0, 0, 0x84)
		if rc != 0 {
			return errors.New("Conecta el visor de Android y pulsa Win + P → Extender.")
		}
		return nil
	default:
		return errors.New("Opción desconocida.")
	}
	code, _, _ := syscall.NewLazyDLL(sdSystemFile("shell32.dll")).NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(utf("open"))), uintptr(unsafe.Pointer(utf(dest))), 0, 0, 1)
	if code <= 32 {
		return errors.New("Windows no pudo abrir esta opción.")
	}
	return nil
}
