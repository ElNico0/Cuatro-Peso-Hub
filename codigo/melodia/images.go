package melodia

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const maxPicture = 24 * MiB
const maxPage = 9 * MiB
const maxPictures = 36

var invalidPage = errors.New("Usa un enlace público de una publicación, un video o una imagen.")
var restricted = errors.New("Esta publicación requiere acceso o tiene restricciones.")
var noPictures = errors.New("La página no compartió imágenes públicas. Prueba el enlace directo a la publicación o a la imagen.")

func publicURL(raw string) (*url.URL, error) {
	s := strings.TrimSpace(raw)
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, e := url.Parse(s)
	if e != nil || u.User != nil || u.Hostname() == "" || u.Host != u.Hostname() || len(s) > 16384 || (u.Scheme != "https" && u.Scheme != "http") {
		return nil, invalidPage
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if strings.Contains(host, "%") || host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") {
		return nil, invalidPage
	}
	if ip, e := netip.ParseAddr(host); e == nil {
		if !isPublic(ip) {
			return nil, invalidPage
		}
	} else if !strings.Contains(host, ".") {
		return nil, invalidPage
	}
	u.Fragment = ""
	return u, nil
}

var localBlocks = []netip.Prefix{
	netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("2001::/32"), netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("::/96"),
}

func isPublic(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, p := range localBlocks {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

// Resolve once per connection and connect only to the verified numeric address.
func dialWeb(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, e := net.SplitHostPort(addr)
	if e != nil || (port != "80" && port != "443") {
		return nil, invalidPage
	}
	ips, e := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if e != nil {
		return nil, e
	}
	d := net.Dialer{Timeout: 5 * time.Second}
	for _, ip := range ips {
		if !isPublic(ip) {
			continue
		}
		c, err := d.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return c, nil
		}
	}
	return nil, invalidPage
}

var photoHTTP = &http.Client{
	Timeout:   22 * time.Second,
	Transport: &http.Transport{DialContext: dialWeb, ForceAttemptHTTP2: true, IdleConnTimeout: 25 * time.Second, TLSHandshakeTimeout: 8 * time.Second, ResponseHeaderTimeout: 14 * time.Second, MaxConnsPerHost: 5},
	CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) > 5 {
			return invalidPage
		}
		r.Header.Del("Referer")
		_, e := publicURL(r.URL.String())
		return e
	},
}

func imageType(b []byte) string {
	kind := http.DetectContentType(b)
	switch kind {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp":
		return kind
	}
	if len(b) > 16 && string(b[4:8]) == "ftyp" && (string(b[8:12]) == "avif" || string(b[8:12]) == "avis") {
		return "image/avif"
	}
	return ""
}
func webBytes(ctx context.Context, raw string, picture bool) ([]byte, *url.URL, error) {
	u, err := publicURL(raw)
	if err != nil {
		return nil, nil, err
	}
	req, e := http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	if e != nil {
		return nil, nil, invalidPage
	}
	if picture {
		req.Header.Set("Accept", "image/avif,image/webp,image/*")
	} else {
		req.Header.Set("Accept", "text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.6")
	}
	res, e := photoHTTP.Do(req)
	if e != nil {
		return nil, nil, errors.New("No se pudo conectar con la página. Revisa el enlace y tu conexión.")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, nil, fmt.Errorf("El sitio no entregó el contenido (HTTP %d). Prueba un enlace público directo.", res.StatusCode)
	}
	size := int64(maxPage)
	if picture || strings.HasPrefix(res.Header.Get("Content-Type"), "image/") {
		size = maxPicture
	}
	if res.ContentLength > size {
		return nil, nil, errors.New("El contenido es demasiado grande. El límite por imagen es de 24 MB.")
	}
	b, e := io.ReadAll(io.LimitReader(res.Body, size+1))
	if e != nil || len(b) == 0 || int64(len(b)) > size {
		return nil, nil, errors.New("No se pudo leer el contenido completo.")
	}
	return b, res.Request.URL, nil
}

type gallery struct {
	Site  string   `json:"site"`
	Items []string `json:"items"`
	Note  string   `json:"note,omitempty"`
}

func (g *gallery) add(base *url.URL, raw string) {
	if len(g.Items) >= maxPictures || raw == "" {
		return
	}
	u, e := base.Parse(strings.TrimSpace(raw))
	if e != nil {
		return
	}
	u, e = publicURL(u.String())
	if e != nil {
		return
	}
	for _, other := range g.Items {
		if other == u.String() {
			return
		}
	}
	g.Items = append(g.Items, u.String())
}

// Video posts that have no HTML thumbnail can still have one in their public video metadata.
func videoThumbnail(ctx context.Context, link sourceLink) string {
	if link.Site != "X" && link.Site != "TikTok" {
		return ""
	}
	dir, e := os.MkdirTemp("", "MCPreview-")
	if e != nil {
		return ""
	}
	defer os.RemoveAll(dir)
	_, e = execute(ctx, dir, "yt-dlp", "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir", "--no-playlist", "--playlist-items", "1", "--age-limit", "17", "--no-warnings", "--no-color", "--no-progress", "--encoding", "utf-8", "--no-js-runtimes", "--socket-timeout", "10", "--retries", "0", "--extractor-retries", "0", "--use-extractors", "twitter,tiktok,vm.tiktok", "--skip-download", "--print-to-file", "%(thumbnail)s", filepath.Join(dir, "url.txt"), "--", link.URL)
	if e != nil {
		return ""
	}
	b, e := os.ReadFile(filepath.Join(dir, "url.txt"))
	if e != nil {
		return ""
	}
	s := strings.TrimSpace(string(b))
	if !strings.HasPrefix(s, "https://") {
		return ""
	}
	return s
}

func discover(ctx context.Context, raw string) (gallery, []byte, error) {
	g := gallery{}
	base, e := publicURL(raw)
	if e != nil {
		return g, nil, e
	}
	g.Site = strings.TrimPrefix(base.Hostname(), "www.")
	link, _ := parseLink(raw)
	if link.Site != "" {
		g.Site = link.Site
		base, _ = url.Parse(link.URL)
	}
	if link.Site == "YouTube" {
		g.Items = []string{"cover?v=" + link.ID}
		return g, nil, nil
	}
	if link.Site == "Instagram" {
		page, final, err := webBytes(ctx, "https://www.instagram.com/p/"+link.ID+"/embed/", false)
		if err == nil {
			if e := parsePage(&g, final, page); e != nil {
				return g, nil, e
			}
			if len(g.Items) > 0 {
				return g, nil, nil
			}
		}
	}
	page, final, e := webBytes(ctx, base.String(), false)
	if e == nil {
		if imageType(page) != "" {
			return g, page, nil
		}
		if err := parsePage(&g, final, page); err != nil {
			return g, nil, err
		}
		if len(g.Items) > 0 {
			return g, nil, nil
		}
	}
	if thumb := videoThumbnail(ctx, link); thumb != "" {
		g.add(base, thumb)
		if len(g.Items) > 0 {
			return g, nil, nil
		}
	}
	if e != nil {
		return g, nil, e
	}
	return g, nil, noPictures
}
func photoHandler(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16384))
	if err != nil || len(bytes.TrimSpace(data)) == 0 {
		http.Error(w, invalidPage.Error(), 400)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 55*time.Second)
	defer cancel()
	var b []byte
	if r.URL.Path == "gallery" {
		var g gallery
		g, b, err = discover(ctx, string(data))
		if err == nil && b == nil {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(g)
			return
		}
	} else {
		b, _, err = webBytes(ctx, string(data), true)
	}
	if err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	kind := imageType(b)
	if kind == "" {
		http.Error(w, "No se recibió una imagen compatible.", 422)
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Write(b)
}
