package headless

import (
	"context"
	"errors"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoCore/bundle/bundletest"
)

func TestNetworkList(t *testing.T) {
	for list, want := range map[string]string{
		"":                               "",
		" , ":                            "",
		"192.0.2.5":                      "192.0.2.5/32",
		"192.0.2.77/24,2001:db8::1":      "192.0.2.0/24, 2001:db8::1/128",
		"192.0.2.5\n198.51.100.0/24":     "192.0.2.5/32, 198.51.100.0/24",
		"::ffff:192.0.2.5":               "192.0.2.5/32",
		"192.0.2.0/33":                   "refused",
		"example.com":                    "refused",
		"192.0.2.5, x":                   "refused",
		"fe80::1%eth0":                   "refused",
		"::ffff:192.0.2.0/120":           "refused",
		strings.Repeat("192.0.2.5,", 21): "refused",
	} {
		got := "refused"
		if prefixes, ok := parseNetworks(list); ok {
			got = networkList(prefixes)
		}
		if got != want {
			t.Errorf("%q = %q, want %q", list, got, want)
		}
	}
}

// library shows documents and assets below 100 only.
type library struct{ bundle.Host }

func (library) GetDocument(_ context.Context, _ bundle.Access, id int64) (*bundle.Document, error) {
	switch {
	case id == 500:
		return nil, errors.New("database is away")
	case id >= 100:
		return nil, bundle.ErrForbidden
	}
	return &bundle.Document{ID: id}, nil
}
func (library) GetAsset(_ context.Context, _ bundle.Access, id int64) (*bundle.Asset, error) {
	if id >= 100 {
		return nil, bundle.ErrNotFound
	}
	return &bundle.Asset{ID: id}, nil
}

func TestManagerCannotExtendRights(t *testing.T) {
	d := &delivery{host: library{}}
	was := policy{
		Enabled: true, Reader: 7, Site: "main", Language: "en", Scopes: []string{"documents"},
		Documents: []int64{3, 200}, Assets: []int64{4, 300}, Fields: map[string][]string{"title": {"text"}},
	}
	for name, test := range map[string]struct {
		change func(*policy)
		want   int
	}{
		"nothing":              {func(*policy) {}, 200},
		"empty list":           {func(p *policy) { p.Origins = []string{} }, 200},
		"visible content":      {func(p *policy) { p.Documents, p.Assets = []int64{3, 5, 200}, []int64{6} }, 200},
		"fewer documents":      {func(p *policy) { p.Documents = nil }, 200},
		"switch off":           {func(p *policy) { p.Enabled = false }, 200},
		"hidden document":      {func(p *policy) { p.Documents = []int64{3, 201} }, 403},
		"hidden asset":         {func(p *policy) { p.Assets = []int64{301} }, 403},
		"database error":       {func(p *policy) { p.Documents = []int64{500} }, 503},
		"field of a hidden":    {func(p *policy) { p.Fields = map[string][]string{"title": {"text", "note"}} }, 403},
		"field of the visible": {func(p *policy) { p.Documents, p.Fields = []int64{3}, map[string][]string{"intro": {"text"}} }, 200},
		"reader":               {func(p *policy) { p.Reader = 8 }, 403},
		"scopes":               {func(p *policy) { p.Scopes = []string{"documents", "create"} }, 403},
		"origins":              {func(p *policy) { p.Origins = []string{"https://a.example"} }, 403},
		"visual origin":        {func(p *policy) { p.VisualOrigin = "https://a.example" }, 403},
		"drafts":               {func(p *policy) { p.InlineDrafts = true }, 403},
		"actions":              {func(p *policy) { p.Actions = map[string]string{"a": "email"} }, 403},
		"files":                {func(p *policy) { p.Files = []int64{1} }, 403},
		"write fields":         {func(p *policy) { p.Write = []string{"title"} }, 403},
		"read fields":          {func(p *policy) { p.Read = []string{"title"} }, 403},
		"site":                 {func(p *policy) { p.Site = "other" }, 403},
	} {
		next := was
		next.Fields = maps.Clone(was.Fields)
		next.Documents, next.Assets = slices.Clone(was.Documents), slices.Clone(was.Assets)
		test.change(&next)
		if got := d.managerChange(t.Context(), bundletest.UserAccess(t, 2, false, permissionManage), was, next); got != test.want {
			t.Errorf("%s = %d, want %d", name, got, test.want)
		}
	}
	off := was
	off.Enabled = false
	if got := d.managerChange(t.Context(), bundletest.UserAccess(t, 2, false, permissionManage), off, was); got != 403 {
		t.Errorf("switch on = %d", got)
	}
}

func TestManagerCannotIssueKeys(t *testing.T) {
	d := New(Config{}).(*delivery)
	m := &mailFixture{a: bundletest.UserAccess(t, 2, false, permissionManage)}
	d.BindHost(m)
	w := httptest.NewRecorder()
	d.AdminHandler().ServeHTTP(w, httptest.NewRequest("GET", admin, nil))
	if w.Code != 200 {
		t.Fatal("page", w.Code)
	}
	for _, name := range []string{"issue", "limit", "other"} {
		if got := d.managerMay(t.Context(), m.a, &command{Action: name, App: "Demo"}); got != http.StatusForbidden {
			t.Errorf("%s = %d", name, got)
		}
	}
}
