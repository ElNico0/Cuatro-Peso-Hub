package melodia

import (
	"bytes"
	"encoding/json"
	"io"
	"net/url"
	"strings"

	"golang.org/x/net/html"
)

type obj = map[string]any

func at(data any, keys ...string) any {
	for _, k := range keys {
		m, _ := data.(obj)
		data = m[k]
	}
	return data
}
func str(x any) string { s, _ := x.(string); return s }
func list(x any) []any { s, _ := x.([]any); return s }

func (g *gallery) instagram(base *url.URL, script []byte) error {
	_, tail, ok := bytes.Cut(script, []byte(`"contextJSON":`))
	if !ok {
		return nil
	}
	var s string
	if json.NewDecoder(bytes.NewReader(tail)).Decode(&s) != nil || s == "" {
		return nil
	}
	var doc obj
	if json.Unmarshal([]byte(s), &doc) != nil {
		return nil
	}
	post := at(doc, "gql_data", "shortcode_media")
	if at(doc, "context", "copyright_blocked") == true || at(post, "owner", "is_private") == true || at(post, "is_age_restricted") == true {
		return restricted
	}
	addPhoto := func(node any) {
		src := str(at(node, "display_url"))
		if src == "" {
			for _, r := range list(at(node, "display_resources")) {
				if u := str(at(r, "src")); u != "" {
					src = u
				}
			}
		}
		g.add(base, src)
	}
	edges := list(at(post, "edge_sidecar_to_children", "edges"))
	for _, edge := range edges {
		addPhoto(at(edge, "node"))
	}
	if len(edges) > len(g.Items) {
		g.Note = "Instagram solo compartió una parte de la publicación."
	}
	if len(g.Items) == 0 {
		addPhoto(post)
	}
	return nil
}

func (g *gallery) tiktok(base *url.URL, script []byte) error {
	var doc obj
	if json.Unmarshal(script, &doc) != nil {
		return nil
	}
	for _, part := range []string{"webapp.video-detail", "webapp.photo-detail"} {
		post := at(doc, "__DEFAULT_SCOPE__", part, "itemInfo", "itemStruct")
		if post == nil {
			continue
		}
		for _, field := range []string{"secret", "privateItem", "forFriend", "isProhibited", "isContentClassified"} {
			if at(post, field) == true {
				return restricted
			}
		}
		for _, photo := range list(at(post, "imagePost", "images")) {
			for _, u := range list(at(photo, "imageURL", "urlList")) {
				if str(u) != "" {
					g.add(base, str(u))
					break
				}
			}
		}
		if len(g.Items) == 0 {
			for _, k := range []string{"originCover", "cover", "shareCover"} {
				if src := str(at(post, "video", k)); src != "" {
					g.add(base, src)
					break
				}
			}
		}
	}
	return nil
}
func (g *gallery) structured(base *url.URL, v any, level int) {
	if level > 8 || len(g.Items) >= maxPictures {
		return
	}
	switch val := v.(type) {
	case []any:
		for _, child := range val {
			g.structured(base, child, level+1)
		}
	case obj:
		if val["isFamilyFriendly"] == false {
			return
		}
		if val["@type"] == "ImageObject" {
			g.add(base, str(val["contentUrl"]))
		}
		for _, k := range []string{"image", "thumbnailUrl", "associatedMedia"} {
			items := list(val[k])
			if items == nil {
				items = []any{val[k]}
			}
			for _, img := range items {
				src := str(img)
				if src == "" {
					src = str(at(img, "contentUrl"))
				}
				if src == "" {
					src = str(at(img, "url"))
				}
				if src != "" && (k != "associatedMedia" || at(img, "@type") == "ImageObject") {
					g.add(base, src)
				}
			}
		}
		for _, k := range []string{"@graph", "mainEntity", "itemListElement", "item"} {
			g.structured(base, val[k], level+1)
		}
	}
}
func parsePage(g *gallery, base *url.URL, b []byte) error {
	host := strings.TrimPrefix(base.Hostname(), "www.")
	ig := host == "instagram.com"
	tt := host == "tiktok.com" || host == "m.tiktok.com"
	og, tw, ld := gallery{}, gallery{}, gallery{}
	var single, script string
	z := html.NewTokenizer(bytes.NewReader(b))
	for {
		typ := z.Next()
		if typ == html.ErrorToken {
			if z.Err() != io.EOF {
				return noPictures
			}
			break
		}
		if typ == html.TextToken && script != "" {
			data := z.Text()
			switch script {
			case "ig":
				if e := g.instagram(base, data); e != nil {
					return e
				}
			case "tt":
				if e := g.tiktok(base, data); e != nil {
					return e
				}
			case "ld":
				var objData any
				if json.Unmarshal(data, &objData) == nil {
					if at(objData, "isFamilyFriendly") == false {
						return restricted
					}
					ld.structured(base, objData, 0)
				}
			}
			script = ""
			continue
		}
		if typ == html.EndTagToken {
			script = ""
			continue
		}
		if typ != html.StartTagToken && typ != html.SelfClosingTagToken {
			continue
		}
		tok := z.Token()
		attrs := map[string]string{}
		for _, attr := range tok.Attr {
			attrs[attr.Key] = attr.Val
		}
		switch tok.Data {
		case "meta":
			k := attrs["property"]
			if k == "" {
				k = attrs["name"]
			}
			value := attrs["content"]
			switch strings.ToLower(k) {
			case "og:image", "og:image:url", "og:image:secure_url":
				og.add(base, value)
			case "twitter:image", "twitter:image:src", "thumbnail", "thumbnailurl":
				tw.add(base, value)
			case "rating", "content-rating":
				switch strings.ToLower(value) {
				case "adult", "mature", "restricted", "rta-5042-1996-1400-1577-rta":
					return restricted
				}
			}
		case "link":
			if attrs["rel"] == "image_src" {
				tw.add(base, attrs["href"])
			}
		case "img":
			if ig && strings.Contains(attrs["class"], "EmbeddedMediaImage") {
				single = attrs["src"]
			}
		case "video":
			tw.add(base, attrs["poster"])
		case "script":
			switch {
			case tt && attrs["id"] == "__UNIVERSAL_DATA_FOR_REHYDRATION__":
				script = "tt"
			case attrs["type"] == "application/ld+json":
				script = "ld"
			case ig:
				script = "ig"
			}
		}
	}
	if len(g.Items) == 0 && single != "" {
		g.add(base, single)
	}
	if len(g.Items) == 0 {
		switch {
		case len(og.Items) > 0:
			g.Items = og.Items
		case len(ld.Items) > 0:
			g.Items = ld.Items
		default:
			g.Items = tw.Items
		}
		if ig && len(g.Items) > 0 {
			g.Note = "Instagram solo compartió la vista previa pública."
		}
	}
	return nil
}
