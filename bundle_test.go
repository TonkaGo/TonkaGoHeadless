package headless

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	tonkago "github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoCore/bundle/bundletest"
)

type reader struct {
	bundle.Host
	access bundle.Access
	doc    bundle.Document
}

func (h *reader) UserAccess(context.Context, int64) (bundle.Access, error) { return h.access, nil }
func (h *reader) EachDocument(_ context.Context, a bundle.Access, f bundle.DocumentFilter, visit func(bundle.Document) bool) error {
	if a.UserID() != 7 || f.SiteKey != "shop" || f.Language != "en" || f.Published == nil || !*f.Published || f.Type != "document" {
		return bundle.ErrNoAccess
	}
	visit(h.doc)
	return nil
}
func TestDelivery(t *testing.T) {
	h := &reader{access: bundletest.UserAccess(t, 7, false), doc: bundle.Document{ID: 3, Path: "/about", Language: "en", SiteKey: "shop", Type: "document", Published: true, Template: "private"}}
	b := New(Config{ReaderID: 7, Site: "shop", Language: "en", DocumentIDs: []int64{3}})
	_ = tonkago.WithBundle(b)
	b.(bundle.HostAware).BindHost(h)
	check := func(b tonkago.Bundle, path string, status int, body string) {
		t.Helper()
		mux := http.NewServeMux()
		for _, route := range b.(bundle.PublicRouteProvider).PublicRoutes() {
			mux.Handle("/b/"+b.Manifest().Key+route.Path, route.Handler)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", "/b/headless/v1/"+path, nil))
		if w.Code != status || w.Body.String() != body+"\n" || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
	}
	const ok = `{"id":3,"path":"/about","language":"en"}`
	const denied = `{"error":"not_found"}`
	const invalid = `{"error":"invalid_input"}`
	check(Bundle(), "documents/3", 404, denied)
	check(b, "documents/3", 200, ok)
	check(b, "resolve?path=/about", 200, ok)
	check(b, "documents/0", 400, invalid)
	check(b, "resolve?path=/about&path=/", 400, invalid)
	check(b, "documents/4", 404, denied)
	check(b, "resolve?path=/other", 404, denied)
	original := h.doc
	for _, change := range []func(*bundle.Document){
		func(d *bundle.Document) { d.Published = false },
		func(d *bundle.Document) { d.SiteKey = "other" },
		func(d *bundle.Document) { d.Language = "de" },
		func(d *bundle.Document) { d.Type = "email" },
		func(d *bundle.Document) { d.ID = 4 },
	} {
		h.doc = original
		change(&h.doc)
		check(b, "resolve?path=/about", 404, denied)
		check(b, "documents/3", 404, denied)
	}
	h.doc = original
	h.access = bundletest.UserAccess(t, 7, true)
	check(b, "documents/3", 404, denied)
	h.access = bundle.Access{}
	check(b, "documents/3", 404, denied)
}
