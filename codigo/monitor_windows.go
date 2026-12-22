package main

import (
	"errors"
	"image"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	monGDI      = syscall.NewLazyDLL("gdi32.dll")
	monDPI      = user32.NewProc("SetThreadDpiAwarenessContext")
	monInfoProc = user32.NewProc("GetMonitorInfoW")
	monBlt      = monGDI.NewProc("StretchBlt")
	monCursor   = user32.NewProc("GetCursorInfo")
	monDraw     = user32.NewProc("DrawIconEx")
	monFlush    = monGDI.NewProc("GdiFlush")
	errScreen   = errors.New("No se pudo leer la pantalla extendida de Windows.")
)

type winScreenInfo struct {
	Size       uint32
	Area, Work [4]int32
	Flags      uint32
	Device     [32]uint16
}

func secondary(h uintptr) (secondDisplay, bool) {
	var info winScreenInfo
	info.Size = uint32(unsafe.Sizeof(info))
	ok, _, _ := monInfoProc.Call(h, uintptr(unsafe.Pointer(&info)))
	if ok == 0 || info.Flags&1 != 0 {
		return secondDisplay{}, false
	}
	a := info.Area
	d := secondDisplay{Device: strings.TrimPrefix(syscall.UTF16ToString(info.Device[:]), "\\\\.\\"), X: int(a[0]), Y: int(a[1]), Width: int(a[2] - a[0]), Height: int(a[3] - a[1])}
	return d, d.Width > 0 && d.Height > 0 && d.Device != ""
}

// Keep the callback allocated once. EnumDisplayMonitors is synchronous.
var enumerateMu sync.Mutex
var enumerated map[uintptr]secondDisplay
var screenEnumCallback = syscall.NewCallback(func(h, dc, rect, param uintptr) uintptr {
	if d, ok := secondary(h); ok {
		enumerated[h] = d
	}
	return 1
})

func screenMap() (map[uintptr]secondDisplay, error) {
	enumerateMu.Lock()
	defer enumerateMu.Unlock()
	enumerated = make(map[uintptr]secondDisplay)
	ok, _, _ := user32.NewProc("EnumDisplayMonitors").Call(0, 0, screenEnumCallback, 0)
	if ok == 0 {
		return nil, errScreen
	}
	return enumerated, nil
}
func setScreenDPI() uintptr {
	if monDPI.Find() != nil {
		return 0
	}
	prev, _, _ := monDPI.Call(^uintptr(3)) // PER_MONITOR_AWARE_V2
	if prev == 0 {
		prev, _, _ = monDPI.Call(^uintptr(2))
	}
	return prev
}
func restoreScreenDPI(prev uintptr) {
	if prev != 0 {
		monDPI.Call(prev)
	}
}
func extendedDisplays() ([]secondDisplay, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer restoreScreenDPI(setScreenDPI())
	displays, e := screenMap()
	out := make([]secondDisplay, 0, len(displays))
	for _, d := range displays {
		out = append(out, d)
	}
	return out, e
}
func openMonitorHelp(action string) bool {
	var dest string
	switch action {
	case "monitor-settings":
		dest = "ms-settings:display"
	case "monitor-driver":
		dest = "https://github.com/VirtualDrivers/Virtual-Display-Driver/releases/latest"
	default:
		return false
	}
	code, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(utf("open"))), uintptr(unsafe.Pointer(utf(dest))), 0, 0, 1)
	return code > 32
}

type desktopSource struct {
	display                                secondDisplay
	h, previousDPI, dc, mem, bmp, previous uintptr
	raw                                    []byte
	im                                     *image.RGBA
}

func (s *desktopSource) close() {
	if s.previous != 0 && s.previous != ^uintptr(0) {
		monGDI.NewProc("SelectObject").Call(s.mem, s.previous)
	}
	if s.bmp != 0 {
		monGDI.NewProc("DeleteObject").Call(s.bmp)
	}
	if s.mem != 0 {
		monGDI.NewProc("DeleteDC").Call(s.mem)
	}
	if s.dc != 0 {
		user32.NewProc("ReleaseDC").Call(0, s.dc)
	}
	restoreScreenDPI(s.previousDPI)
}
func openScreen(m *monitorConfig) (screenSource, error) {
	s := &desktopSource{display: m.display, previousDPI: setScreenDPI()}
	success := false
	defer func() {
		if !success {
			s.close()
		}
	}()
	all, err := screenMap()
	if err != nil {
		return nil, err
	}
	for h, d := range all {
		if d == m.display {
			s.h = h
			break
		}
	}
	if s.h == 0 {
		return nil, errScreen
	}
	s.dc, _, _ = user32.NewProc("GetDC").Call(0)
	if s.dc == 0 {
		return nil, errScreen
	}
	s.mem, _, _ = monGDI.NewProc("CreateCompatibleDC").Call(s.dc)
	if s.mem == 0 {
		return nil, errScreen
	}
	w, h := m.size()
	// BITMAPINFOHEADER: negative height selects top-down 32-bit BGRX.
	info := [11]int32{40, int32(w), -int32(h), 32<<16 | 1}
	var bits unsafe.Pointer
	s.bmp, _, _ = monGDI.NewProc("CreateDIBSection").Call(s.dc, uintptr(unsafe.Pointer(&info[0])), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if s.bmp == 0 || bits == nil {
		return nil, errScreen
	}
	s.previous, _, _ = monGDI.NewProc("SelectObject").Call(s.mem, s.bmp)
	if s.previous == 0 || s.previous == ^uintptr(0) {
		return nil, errScreen
	}
	monGDI.NewProc("SetStretchBltMode").Call(s.mem, 4)
	monGDI.NewProc("SetBrushOrgEx").Call(s.mem, 0, 0, 0)
	s.raw = unsafe.Slice((*byte)(bits), 4*w*h)
	s.im = image.NewRGBA(image.Rect(0, 0, w, h))
	success = true
	return s, nil
}

func (s *desktopSource) frame() (*image.RGBA, error) {
	d, valid := secondary(s.h)
	if !valid || d != s.display {
		return nil, errScreen
	}
	w, h := s.im.Rect.Dx(), s.im.Rect.Dy()
	ok, _, _ := monBlt.Call(s.mem, 0, 0, uintptr(w), uintptr(h), s.dc, uintptr(d.X), uintptr(d.Y), uintptr(d.Width), uintptr(d.Height), 0x40cc0020)
	if ok == 0 {
		return nil, errScreen
	}
	var cursor struct {
		Size, Flags uint32
		Icon        uintptr
		X, Y        int32
	}
	cursor.Size = uint32(unsafe.Sizeof(cursor))
	if yes, _, _ := monCursor.Call(uintptr(unsafe.Pointer(&cursor))); yes != 0 && cursor.Flags&1 != 0 {
		x, y := int(cursor.X)-d.X, int(cursor.Y)-d.Y
		if x >= 0 && x < d.Width && y >= 0 && y < d.Height {
			n := uintptr(max(15, 32*w/d.Width))
			monDraw.Call(s.mem, uintptr(x*w/d.Width), uintptr(y*h/d.Height), cursor.Icon, n, n, 0, 0, 3)
		}
	}
	if ok, _, _ := monFlush.Call(); ok == 0 {
		return nil, errScreen
	}
	if after, ok := secondary(s.h); !ok || after != d {
		return nil, errScreen
	}
	dst, src := s.im.Pix, s.raw
	for i := 0; i < len(src); i += 4 {
		dst[i], dst[i+1], dst[i+2], dst[i+3] = src[i+2], src[i+1], src[i], 255
	}
	return s.im, nil
}
