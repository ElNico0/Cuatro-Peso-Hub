package melodia

import (
	"net/http"
	"os"
	"path/filepath"
)

func preferenceFile() (string, error) {
	root, e := os.UserConfigDir()
	if e != nil {
		return "", e
	}
	return filepath.Join(root, "Melodia Cuatro Peso", "omitir-aviso"), nil
}

func skipWelcome() bool {
	p, e := preferenceFile()
	if e != nil {
		return false
	}
	data, e := os.ReadFile(p)
	return e == nil && string(data) == "1"
}

func welcome(w http.ResponseWriter, r *http.Request) {
	path, err := preferenceFile()
	if err == nil {
		switch r.URL.Query().Get("skip") {
		case "1":
			if err = os.MkdirAll(filepath.Dir(path), 0700); err == nil {
				err = os.WriteFile(path, []byte("1"), 0600)
			}
		case "0":
			err = os.Remove(path)
			if os.IsNotExist(err) {
				err = nil
			}
		default:
			http.Error(w, "Preferencia no válida.", 400)
			return
		}
	}
	if err != nil {
		http.Error(w, "No se pudo guardar la preferencia en tu perfil.", 500)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
