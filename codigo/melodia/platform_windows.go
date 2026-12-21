package melodia

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
)

const extension = ".exe"

func hideChild(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.Cancel = func() error {
		kill := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "taskkill.exe"), "/PID", strconv.Itoa(cmd.Process.Pid), "/T", "/F")
		kill.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
		if e := kill.Run(); e != nil {
			return cmd.Process.Kill()
		}
		return nil
	}
}
