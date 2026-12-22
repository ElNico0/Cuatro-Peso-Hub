package main

import "errors"

var noWindowsMonitor = errors.New("El segundo monitor requiere Windows 10 u 11.")

func extendedDisplays() ([]secondDisplay, error)        { return nil, noWindowsMonitor }
func openMonitorHelp(action string) bool                { return false }
func openScreen(m *monitorConfig) (screenSource, error) { return nil, noWindowsMonitor }
