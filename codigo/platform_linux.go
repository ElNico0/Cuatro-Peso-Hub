// Servidor de desarrollo. Ejecutar desde una terminal y detener con Ctrl+C.
package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
)

func show(url string) error { fmt.Println(url); select {} }
func showErr(s string)      { fmt.Fprintln(os.Stderr, s); os.Exit(1) }
func chooseFile() (string, error) {
	return "", errors.New("En modo de desarrollo, pega la ruta completa")
}
func openLocal(path string) error {
	c := exec.Command("xdg-open", path)
	if e := c.Start(); e != nil {
		return e
	}
	go c.Wait()
	return nil
}

func chooseVideo() (string, error) {
	return "", errors.New("El selector nativo de videos requiere Windows.")
}
