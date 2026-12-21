package melodia

import (
	"context"
	"io"
	"net/http"
	"os/exec"
	"path/filepath"
	"time"
)

// Vocalia sends only raw, stereo PCM16. FFmpeg never receives a user path.
func VocalMP3(w http.ResponseWriter, r *http.Request, host string) {
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host || r.Header.Get("Content-Type") != "application/octet-stream" || r.ContentLength <= 0 || r.ContentLength%4 != 0 || r.ContentLength > 1024<<20 {
		http.Error(w, "Audio no válido", 400)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(localTools(), "ffmpeg"+extension), "-nostdin", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", "44100", "-ac", "2", "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "320k", "-f", "mp3", "pipe:1")
	hideChild(cmd)
	cmd.Stdin = io.LimitReader(r.Body, r.ContentLength)
	out, e := cmd.Output()
	if e != nil || len(out) == 0 {
		http.Error(w, "No se pudo codificar el MP3. Revisa FFmpeg o elige WAV.", 500)
		return
	}
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Write(out)
}
