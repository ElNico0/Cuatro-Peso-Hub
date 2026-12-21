package melodia

import (
	"errors"
	"net/url"
	"regexp"
	"strings"
)

type sourceLink struct {
	Site string
	URL  string
	ID   string
}

var (
	xPost  = regexp.MustCompile(`^/(?:(?:i/web|[0-9A-Za-z_]{1,30})/status|statuses)/([0-9]{1,22})(/(?:video|photo)/[1-9][0-9]?)?$`)
	insta  = regexp.MustCompile(`^/(?:[A-Za-z0-9_.]+/)?(p|reels?|tv)/([a-zA-Z0-9_-]{3,80})$`)
	tiktok = regexp.MustCompile(`^/@[a-zA-Z0-9_.-]+/video/([0-9]{5,25})$`)
	short  = regexp.MustCompile(`^/[a-zA-Z0-9_-]{3,64}$`)
	ytPath = regexp.MustCompile(`^/(?:shorts|embed|v|live)/([a-zA-Z0-9_-]{11})$`)
)

func parseLink(raw string) (sourceLink, error) {
	bad := errors.New("Pega el enlace a un video de YouTube, TikTok, Instagram o a una publicación de X (Twitter).")
	s := strings.TrimSpace(raw)
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, e := url.Parse(s)
	if e != nil || u.User != nil || u.Host == "" || u.Host != u.Hostname() || (u.Scheme != "http" && u.Scheme != "https") {
		return sourceLink{}, bad
	}
	host := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	path := strings.TrimSuffix(u.Path, "/")
	switch host {
	case "youtube.com", "music.youtube.com", "m.youtube.com", "youtube-nocookie.com", "youtu.be":
		var id string
		if host == "youtu.be" {
			id = strings.TrimPrefix(path, "/")
		} else if path == "/watch" {
			id = u.Query().Get("v")
		} else if m := ytPath.FindStringSubmatch(path); m != nil {
			id = m[1]
		}
		if idRE.MatchString(id) {
			return sourceLink{"YouTube", watch(id), id}, nil
		}
	case "x.com", "mobile.x.com", "twitter.com", "mobile.twitter.com", "m.twitter.com":
		if m := xPost.FindStringSubmatch(path); m != nil {
			return sourceLink{"X", "https://x.com" + path, m[1]}, nil
		}
	case "instagram.com", "m.instagram.com":
		if m := insta.FindStringSubmatch(path); m != nil && !strings.HasPrefix(path, "/share/") {
			return sourceLink{"Instagram", "https://www.instagram.com/" + m[1] + "/" + m[2] + "/", m[2]}, nil
		}
	case "tiktok.com", "m.tiktok.com":
		if m := tiktok.FindStringSubmatch(path); m != nil {
			return sourceLink{"TikTok", "https://www.tiktok.com" + path, m[1]}, nil
		}
		if strings.HasPrefix(path, "/t/") && short.MatchString(path[2:]) {
			return sourceLink{"TikTok", "https://www.tiktok.com" + path + "/", path[3:]}, nil
		}
	case "vm.tiktok.com", "vt.tiktok.com":
		if short.MatchString(path) {
			return sourceLink{"TikTok", "https://" + host + path + "/", path[1:]}, nil
		}
	}
	return sourceLink{}, bad
}
