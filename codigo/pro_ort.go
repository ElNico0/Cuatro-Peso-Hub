package main

// Native inference only runs in a short-lived child. Keeping the large session
// outside the UI process also lets Cancel interrupt a native call or a GPU hang.
import (
	"archive/zip"
	"crypto/sha256"
	"errors"
	"fmt"
	"github.com/ebitengine/purego"
	"io"
	"math"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"
)

const blockSize = 131072
const planes = 53
const nativeSource = "https://github.com/tucktuckg00se/intersect-ort-providers/releases/download/ort-1.24.2/onnxruntime-"

var mega = component{"mvsep_mega_53.onnx", "https://github.com/tucktuckg00se/intersect-stem-models/releases/download/v0.2.0/mvsep_mega_53.onnx", "d3b1c838303a44cffdb7358c536ec99ebf8ded1f1c34075144c413839b40101a", 1415950413}

func verified(dir string, c component) (*os.File, error) {
	f, e := os.Open(filepath.Join(dir, c.Name))
	if e != nil {
		return nil, e
	}
	h := sha256.New()
	n, e := io.Copy(h, io.LimitReader(f, c.Size+1))
	if e != nil || n != c.Size || fmt.Sprintf("%x", h.Sum(nil)) != c.Hash {
		f.Close()
		return nil, errors.New("instalación incompleta")
	}
	return f, nil
}
func runtimeFiles(dir, tmp string, bundle component) error {
	f, e := verified(dir, bundle)
	if e != nil {
		return e
	}
	defer f.Close()
	zr, e := zip.NewReader(f, bundle.Size)
	if e != nil {
		return e
	}
	extracted := 0
	for _, entry := range zr.File {
		if entry.FileInfo().IsDir() || path.Base(path.Dir(entry.Name)) != "lib" {
			continue
		}
		name := path.Base(entry.Name)
		if !strings.HasSuffix(name, ".dll") && !strings.Contains(name, ".so") {
			continue
		}
		rc, e := entry.Open()
		if e != nil {
			return e
		}
		target, e := os.OpenFile(filepath.Join(tmp, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			rc.Close()
			return e
		}
		_, e = io.Copy(target, rc)
		ce := target.Close()
		rc.Close()
		if e != nil {
			return e
		}
		if ce != nil {
			return ce
		}
		extracted++
	}
	if extracted == 0 {
		return errors.New("no se encontraron bibliotecas nativas")
	}
	return nil
}
func pcmBytes(b []float32) []byte { return unsafe.Slice((*byte)(unsafe.Pointer(&b[0])), 4*len(b)) }
func rms(b []float32) float32 {
	var sum float64
	for _, v := range b {
		sum += float64(v) * float64(v)
	}
	return float32(math.Sqrt(sum / float64(len(b))))
}

// OrtMIGraphXProviderOptions is the frozen legacy struct in ONNX Runtime C API.
type migraphxOptions struct {
	deviceID, fp16, fp8, int8, useNativeCal int32
	_                                       int32
	calTable                                *byte
	saveModel                               int32
	_                                       int32
	savePath                                *byte
	loadModel                               int32
	_                                       int32
	loadPath                                *byte
	exhaustiveTune                          bool
	_                                       [7]byte
	memLimit                                uintptr
	arenaExtendStrategy                     int32
	_                                       int32
}

func professionalChild(mode string) error {
	bundle, ok := nativeBundleFor(mode)
	if !ok {
		return errors.New("motor de aceleración no compatible en este sistema")
	}
	baseDir, e := os.UserConfigDir()
	if e != nil {
		return e
	}
	dir := filepath.Join(baseDir, "Cuatro Peso Hub", "Vocalia")
	tmp, e := os.Getwd()
	if e != nil {
		return e
	}
	if e = runtimeFiles(dir, tmp, bundle); e != nil {
		return e
	}
	model, e := verified(dir, mega)
	if e != nil {
		return e
	}
	defer model.Close()
	sym, e := nativeLoad(tmp, mode)
	if e != nil {
		return e
	}
	// Offsets in the stable ONNX Runtime C API v23 table, counted in pointers.
	var getBase func() *[2]uintptr
	var getAPI func(uint32) *[220]uintptr
	purego.RegisterFunc(&getBase, sym("OrtGetApiBase"))
	purego.RegisterFunc(&getAPI, getBase()[0])
	api := getAPI(23)
	if api == nil {
		return errors.New("versión de ONNX Runtime incompatible")
	}
	var env, options, sess, mem, input, output uintptr
	var msg func(uintptr) string
	purego.RegisterFunc(&msg, api[2])
	check := func(status uintptr) {
		if status != 0 {
			panic(msg(status))
		}
	}
	var createEnv func(int32, string, *uintptr) uintptr
	var newOptions func(*uintptr) uintptr
	var set func(uintptr, int32) uintptr
	var toggle func(uintptr) uintptr
	var newSession func(uintptr, *byte, uintptr, *uintptr) uintptr
	var cpuMem func(int32, int32, *uintptr) uintptr
	var wrap func(uintptr, *float32, uintptr, *int64, uintptr, int32, *uintptr) uintptr
	var runModel func(uintptr, uintptr, **byte, *uintptr, uintptr, **byte, uintptr, *uintptr) uintptr
	purego.RegisterFunc(&createEnv, api[3])
	check(createEnv(3, "Cuatro Peso Vocalia", &env))
	purego.RegisterFunc(&toggle, api[6])
	check(toggle(env))
	purego.RegisterFunc(&newOptions, api[10])
	check(newOptions(&options))
	for _, id := range []int{17, 19} {
		purego.RegisterFunc(&toggle, api[id])
		check(toggle(options))
	}
	purego.RegisterFunc(&set, api[13])
	check(set(options, 0))
	purego.RegisterFunc(&set, api[24])
	check(set(options, int32(max(1, min(8, runtime.NumCPU()/2)))))
	purego.RegisterFunc(&set, api[23])
	check(set(options, 1))
	switch mode {
	case "dml":
		fn := sym("OrtSessionOptionsAppendExecutionProvider_DML")
		if fn == 0 {
			return errors.New("DirectML no está disponible en este motor")
		}
		purego.RegisterFunc(&set, fn)
		check(set(options, 0))
	case "cuda":
		var createCUDA func(*uintptr) uintptr
		var appendCUDA func(uintptr, uintptr) uintptr
		var releaseCUDA func(uintptr)
		purego.RegisterFunc(&createCUDA, api[205])
		purego.RegisterFunc(&appendCUDA, api[204])
		purego.RegisterFunc(&releaseCUDA, api[208])
		var cudaOpts uintptr
		check(createCUDA(&cudaOpts))
		defer releaseCUDA(cudaOpts)
		check(appendCUDA(options, cudaOpts))
	case "rocm":
		opts := migraphxOptions{memLimit: ^uintptr(0)}
		var appendMIGX func(uintptr, *migraphxOptions) uintptr
		purego.RegisterFunc(&appendMIGX, api[209])
		check(appendMIGX(options, &opts))
	}
	purego.RegisterFunc(&newSession, api[7])
	path := nativePath(model.Name())
	check(newSession(env, &path[0], options, &sess))
	purego.RegisterFunc(&cpuMem, api[69])
	check(cpuMem(1, 0, &mem))
	purego.RegisterFunc(&wrap, api[49])
	x := make([]float32, blockSize*2)
	y := make([]float32, len(x)*planes)
	var pin runtime.Pinner
	pin.Pin(&x[0])
	pin.Pin(&y[0])
	defer pin.Unpin()
	check(wrap(mem, &x[0], uintptr(4*len(x)), &[]int64{1, 2, blockSize}[0], 3, 1, &input))
	check(wrap(mem, &y[0], uintptr(4*len(y)), &[]int64{1, planes, 2, blockSize}[0], 4, 1, &output))
	purego.RegisterFunc(&runModel, api[9])
	inName, outName := &[]byte("audio\x00")[0], &[]byte("stems\x00")[0]
	var selected [planes]byte
	powers := make([]float32, planes)
	for {
		if _, e = io.ReadFull(os.Stdin, selected[:]); e != nil {
			return e
		}
		if _, e = io.ReadFull(os.Stdin, pcmBytes(x)); e != nil {
			return e
		}
		check(runModel(sess, 0, &inName, &input, 1, &outName, 1, &output))
		for i := range powers {
			powers[i] = rms(y[i*len(x) : (i+1)*len(x)])
			if !(powers[i] >= 0 && powers[i] < 100) {
				return errors.New("resultado no válido")
			}
		}
		if _, e = os.Stdout.Write(pcmBytes(powers)); e != nil {
			return e
		}
		for i, v := range selected {
			if v == 1 {
				if _, e = os.Stdout.Write(pcmBytes(y[i*len(x) : (i+1)*len(x)])); e != nil {
					return e
				}
			}
		}
	}
}
