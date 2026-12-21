package melodia

import "testing"

func TestParseLink(t *testing.T) {
	cases := map[string]string{
		"https://x.com/i/web/status/123456789?s=9":                  "X",
		"https://mobile.twitter.com/a/status/123456789/video/2":     "X",
		"https://www.tiktok.com/@user.name/video/123456789?lang=es": "TikTok",
		"https://www.tiktok.com/t/Abc12/":                           "TikTok",
		"vt.tiktok.com/AbCD/":                                       "TikTok",
		"vm.tiktok.com/AbCD/":                                       "TikTok",
		"www.instagram.com/reel/ABC-12/":                            "Instagram",
		"instagram.com/name/p/ABC-12/?igsh=xyz":                     "Instagram",
		"https://www.youtube.com/shorts/abcdefghijk":                "YouTube",
		"https://youtu.be/abcdefghijk?si=abc":                       "YouTube",
		"music.youtube.com/watch?v=abcdefghijk&list=foo":            "YouTube",
	}
	for raw, want := range cases {
		got, e := parseLink(raw)
		if e != nil || got.Site != want {
			t.Error(raw, e)
		}
		again, e := parseLink(got.URL)
		if e != nil || again != got {
			t.Error("canonical", got, e)
		}
	}
	for _, raw := range []string{"https://x.com.evil.invalid/test/status/1", "https://instagram.com@x.com/a/status/1", "file:///video", "https://x.com:9876/a/status/1", "https://tiktok.com/@user", "https://instagram.com/user/", "https://www.youtube.com/playlist?list=x", "https://x.com/../../status/1", "http://127.0.0.1/"} {
		if _, e := parseLink(raw); e == nil {
			t.Error(raw)
		}
	}
}
