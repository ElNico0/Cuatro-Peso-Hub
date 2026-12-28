package main

import "errors"

const rememberSupported = false

func protectHost(value []byte, encrypt bool) ([]byte, error) {
	return nil, errors.New("Solo disponible en Windows.")
}
