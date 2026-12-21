package melodia

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
)

func inputArgs() []string {
	return []string{"-protocol_whitelist", "file,pipe", "-format_whitelist", "mp3,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,wav,flac,aac,ac3,avi,asf,aiff,ape,mpeg,mpegts,opus,caf,wv,amr,gif,flv"}
}
func ffArgs(input string) []string {
	a := append([]string{"-hide_banner", "-nostdin", "-loglevel", "error", "-y"}, inputArgs()...)
	return append(a, "-i", input)
}

type streamInfo struct {
	Codec       string `json:"codec_name"`
	Type        string `json:"codec_type"`
	Pixels      string `json:"pix_fmt"`
	Width       int
	Height      int
	Disposition struct {
		Art int `json:"attached_pic"`
	}
}

func probe(ctx context.Context, dir, input string) (streamInfo, string, error) {
	var data struct{ Streams []streamInfo }
	var v streamInfo
	audio := ""
	args := append([]string{"-v", "error", "-of", "json", "-show_entries", "stream=codec_name,codec_type,width,height,pix_fmt:stream_disposition=attached_pic"}, inputArgs()...)
	raw, err := execute(ctx, dir, "ffprobe", append(args, "-i", input)...)
	if err != nil || json.Unmarshal([]byte(raw), &data) != nil {
		return v, "", errors.New("No se pudo leer el video. Revisa el archivo y la carpeta bin.")
	}
	for _, s := range data.Streams {
		if s.Type == "video" && s.Disposition.Art == 0 && v.Codec == "" {
			v = s
		}
		if s.Type == "audio" && audio == "" {
			audio = s.Codec
		}
	}
	if v.Width < 1 || v.Height < 1 {
		return v, "", errors.New("No hay una pista de video. Para un archivo de audio, elige MP3.")
	}
	return v, audio, nil
}
func video(ctx context.Context, dir, input string, f map[string]string) error {
	v, audio, e := probe(ctx, dir, input)
	if e != nil {
		return e
	}
	if f["format"] == "gif" {
		return makeGIF(ctx, dir, input, f, v)
	}
	limit := 0
	switch f["resolution"] {
	case "720":
		limit = 720
	case "1080":
		limit = 1080
	}
	resize := limit > 0 && min(v.Width, v.Height) > limit
	passthrough := !resize && v.Width%2 == 0 && v.Height%2 == 0 && v.Codec == "h264" && v.Pixels == "yuv420p"
	for attempt := 0; attempt < 2; attempt++ {
		a := append(ffArgs(input), "-map", "0:V:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1")
		if passthrough && attempt == 0 {
			a = append(a, "-c:v", "copy")
		} else {
			// Use orientation after automatic rotation. Keep the input's display aspect ratio.
			filter := "scale=trunc(iw/2)*2:trunc(ih/2)*2"
			if resize {
				filter = fmt.Sprintf("scale='if(gte(iw,ih),-2,%d)':'if(gte(iw,ih),%d,-2)':flags=lanczos", limit, limit)
			}
			a = append(a, "-vf", filter, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18")
		}
		if audio == "aac" && attempt == 0 {
			a = append(a, "-c:a", "copy")
		} else {
			a = append(a, "-c:a", "aac", "-b:a", "192k")
		}
		a = append(a, "-movflags", "+faststart", "result.mp4")
		if _, e = execute(ctx, dir, "ffmpeg", a...); e == nil {
			return nil
		}
		if ctx.Err() != nil || (!passthrough && audio != "aac") {
			break
		}
	}
	return errors.New("No se pudo generar el MP4. Revisa el video y el espacio disponible.")
}
func seconds(s string) (float64, error) {
	if s == "" {
		return 0, nil
	}
	x, e := strconv.ParseFloat(s, 64)
	if e != nil || math.IsNaN(x) || x < 0 || x > 86400 {
		return 0, errors.New("Revisa los segundos de inicio y duración.")
	}
	return x, nil
}
func makeGIF(ctx context.Context, dir, input string, f map[string]string, v streamInfo) error {
	start, e := seconds(f["start"])
	if e != nil {
		return e
	}
	duration, e := seconds(f["duration"])
	if e != nil {
		return e
	}
	if f["duration"] != "" && duration < 0.1 {
		return errors.New("La duración mínima es 0,1 segundos.")
	}
	size := f["size"]
	fps := f["fps"]
	if v.Codec == "gif" && start == 0 && duration == 0 && (size == "" || size == "auto") && (fps == "" || fps == "auto") {
		return os.Rename(filepath.Join(dir, input), filepath.Join(dir, "result.gif"))
	}
	switch size {
	case "320", "480", "640", "960":
	default:
		size = "640"
	}
	switch fps {
	case "10", "12", "15", "20", "25":
	default:
		fps = "15"
	}
	base := ffArgs(input)
	base = base[:len(base)-2]
	if start > 0 {
		base = append(base, "-ss", fmt.Sprintf("%.6f", start))
	}
	if duration > 0 {
		base = append(base, "-t", fmt.Sprintf("%.6f", duration))
	}
	base = append(base, "-i", input)
	// Generate the palette separately, so the whole clip need not be held in memory.
	filter := fmt.Sprintf("fps=%s,scale='min(iw,%s)':'min(ih,%s)':force_original_aspect_ratio=decrease:flags=lanczos", fps, size, size)
	first := append(append([]string{}, base...), "-an", "-filter_threads", "1", "-map", "0:V:0", "-vf", filter+",palettegen=stats_mode=diff", "-frames:v", "1", "-update", "1", "palette.png")
	_, err := execute(ctx, dir, "ffmpeg", first...)
	if _, e := os.Stat(filepath.Join(dir, "palette.png")); err != nil || e != nil {
		return errors.New("No hay fotogramas en ese tramo. Comprueba el inicio y la duración del GIF.")
	}
	second := append(base, "-i", "palette.png", "-an", "-filter_complex_threads", "1", "-filter_complex", "[0:V:0]"+filter+"[v];[v][1:v]paletteuse=dither=sierra2_4a[out]", "-map", "[out]", "-loop", "0")
	if _, err = execute(ctx, dir, "ffmpeg", append(second, "result.gif")...); err != nil {
		return errors.New("No se pudo crear el GIF. Intenta con un tramo más corto.")
	}
	return nil
}
