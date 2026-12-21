package melodia

import (
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"testing"
)

func TestImages(t *testing.T) {
	base, _ := url.Parse("https://www.instagram.com/p/ABC123/embed/")
	context, _ := json.Marshal(`{"gql_data":{"shortcode_media":{"edge_sidecar_to_children":{"edges":[{"node":{"display_url":"https://photo.example/uno.jpg"}},{"node":{"display_url":"https://photo.example/dos.jpg"}}]}}}}`)
	page := "<meta property='og:image' content='preview.jpg'><script>load({\"contextJSON\":" + string(context) + "})</script>"
	g := gallery{}
	if e := parsePage(&g, base, []byte(page)); e != nil || len(g.Items) != 2 || g.Items[1] != "https://photo.example/dos.jpg" {
		t.Fatal(e, g)
	}
	g = gallery{}
	base, _ = url.Parse("https://example.org/post")
	if e := parsePage(&g, base, []byte(`<meta content="/a.jpg?x=1&amp;y=2" property="og:image"><meta property="og:image" content="/a.jpg?x=1&amp;y=2"><meta property="og:image" content="/b.jpg">`)); e != nil || len(g.Items) != 2 || g.Items[0] != "https://example.org/a.jpg?x=1&y=2" {
		t.Fatal(e, g)
	}
	g = gallery{}
	if e := parsePage(&g, base, []byte(`<script type="application/ld+json">{"image":[{"url":"a.jpg"},"b.png"]}</script>`)); e != nil || len(g.Items) != 2 {
		t.Fatal(e, g)
	}
	g = gallery{}
	if e := parsePage(&g, base, []byte(`<meta name="rating" content="adult"><meta property="og:image" content="example.jpg">`)); e != restricted {
		t.Fatal(e)
	}
}
func TestPublicOnly(t *testing.T) {
	for _, bad := range []string{"http://127.0.0.1", "https://192.168.0.2", "file:///local.png", "https://[::1]", "http://169.254.169.254", "http://[::ffff:127.0.0.1]", "https://a:b@public.example/", "http://localhost", "http://example.org:83"} {
		if _, e := publicURL(bad); e == nil {
			t.Fatal(bad)
		}
	}
}
func TestStartupPreference(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "test")
	t.Setenv("XDG_CONFIG_HOME", dir)
	t.Setenv("AppData", dir)
	if skipWelcome() {
		t.Fatal("unexpected preference")
	}
	for _, s := range []string{"1", "1", "0"} {
		w := httptest.NewRecorder()
		welcome(w, httptest.NewRequest("POST", "/welcome?skip="+s, nil))
		if w.Code != 204 || skipWelcome() != (s == "1") {
			t.Fatal(w.Code, s)
		}
	}
}
