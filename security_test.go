package headless

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	tonkago "github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoCore/bundle/bundletest"
	"github.com/TonkaGo/TonkaGoCore/site"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestPublication(t *testing.T) {
	h := Webhook{Secret: rand.Text() + rand.Text(), Documents: []int64{7}}
	e := tonkago.Event{ID: 9, Name: "document.publish", ElementID: 7, Path: "private"}
	calls := 0
	client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		calls++
		body, err := io.ReadAll(r.Body)
		if err != nil || bytes.Contains(body, []byte("private")) {
			t.Fatal("payload")
		}
		mac := hmac.New(sha256.New, []byte(h.Secret))
		mac.Write([]byte(r.Header.Get("X-TonkaGo-Timestamp") + "."))
		mac.Write(body)
		if hex.EncodeToString(mac.Sum(nil)) != r.Header.Get("X-TonkaGo-Signature") {
			t.Fatal("signature")
		}
		return &http.Response{StatusCode: 503, Body: http.NoBody}, nil
	})}
	for _, url := range []string{"http://example.com", "https://localhost", "https://127.0.0.1", "https://[::1]", "https://10.0.0.1", "https://example.com/?secret=x"} {
		h.URL = url
		if h.deliver(t.Context(), client, e) == nil {
			t.Fatal("unsafe target")
		}
	}
	if calls != 0 {
		t.Fatal("unexpected dial")
	}
	h.URL = "https://example.com/revalidate"
	if h.deliver(t.Context(), client, e) == nil || calls != 1 {
		t.Fatal("expected retry")
	}
	e.ElementID = 8
	if h.deliver(t.Context(), client, e) != nil || calls != 1 {
		t.Fatal("wrong document")
	}
}
func TestProjection(t *testing.T) {
	fields := map[string][]string{"brick:hero": {"headline", "nested"}, "title": {"text"}}
	values := []bundle.Editable{
		{Name: "title", Type: "input", Data: data{"text": "Visible", "other": "private"}},
		{Name: "areas:main", Type: "block", Data: data{"bricks": []any{
			data{"type": "hero", "id": "a", "data": data{"headline": "Welcome", "other": "private", "nested": data{"secret": "private"}}},
			data{"type": "unknown", "id": "private"},
		}}},
	}
	raw, err := json.Marshal(serialize(&bundle.Document{ID: 1, Template: "private"}, values, policy{Fields: fields}))
	if err != nil || bytes.Contains(raw, []byte("private")) || !bytes.Contains(raw, []byte("Welcome")) || !bytes.Contains(raw, []byte("Visible")) {
		t.Fatal(string(raw))
	}
}

type mailFixture struct {
	bundle.Host
	a       bundle.Access
	allowed bool
	sent    int
}

func (m *mailFixture) AccessFromRequest(*http.Request) (bundle.Access, error) { return m.a, nil }
func (m *mailFixture) MailDocument(context.Context, bundle.Access, int64) (*bundle.MailDocument, error) {
	return &bundle.MailDocument{ID: 7, SiteID: 1, Published: true, Path: "/email"}, nil
}
func (m *mailFixture) Can(context.Context, bundle.Access, string, string, string) (bool, error) {
	return m.allowed, nil
}
func (m *mailFixture) MailProfile(context.Context, bundle.Access, int64, string) (string, error) {
	return "shop", nil
}
func (m *mailFixture) MailProfiles(context.Context, bundle.Access, int64) ([]string, error) {
	return nil, nil
}
func (m *mailFixture) MailStatus(context.Context) (bundle.MailStatus, error) {
	return bundle.MailStatus{}, nil
}
func (m *mailFixture) SendRenderedMail(context.Context, bundle.RenderedMail) (site.EmailReceipt, error) {
	return site.EmailReceipt{}, bundle.ErrForbidden
}
func (m *mailFixture) SendMail(_ context.Context, msg site.EmailMessage) (site.EmailReceipt, error) {
	if len(msg.Recipients) != 0 || msg.Profile != "shop" || msg.DocumentID != 7 {
		return site.EmailReceipt{}, bundle.ErrInvalid
	}
	m.sent++
	return site.EmailReceipt{}, nil
}
func TestMailAndAdmin(t *testing.T) {
	m := &mailFixture{}
	d := New(Config{}).(*delivery)
	d.BindHost(m)
	for _, status := range []int{401, 403, 200} {
		if status != 401 {
			m.a = bundletest.UserAccess(t, 2, status == 200)
		}
		w := httptest.NewRecorder()
		d.AdminHandler().ServeHTTP(w, httptest.NewRequest("GET", admin, nil))
		if w.Code != status {
			t.Fatal(w.Code)
		}
	}
	user := bundletest.UserAccess(t, 4, false)
	for _, tc := range []struct {
		body string
		want int
	}{
		{`{"variables":{"name":"Sam"}}`, 403},
		{`{"variables":{"name":"Sam"},"to":"other"}`, 400},
		{`{"variables":{"other":"Sam"}}`, 400},
		{`{"variables":{"name":"Sam"}}`, 200},
	} {
		r := httptest.NewRequest("POST", "/", strings.NewReader(tc.body))
		r.Header.Set("Content-Type", "application/json")
		_, status := d.mail(r, httptest.NewRecorder(), policy{Email: 7, Variables: []string{"name"}}, user)
		if status != tc.want {
			t.Fatal(status)
		}
		m.allowed = true
	}
	if m.sent != 1 {
		t.Fatal(m.sent)
	}
}

func TestContractAndLabels(t *testing.T) {
	spec, err := os.ReadFile("openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths map[string]map[string]json.RawMessage
	}
	if err = json.Unmarshal(spec, &doc); err != nil {
		t.Fatal(err)
	}
	for _, op := range operations() {
		if _, ok := doc.Paths["/api/"+op.route][strings.ToLower(op.method)]; !ok {
			t.Error(op)
		}
	}
	var rows map[string][]string
	if err = json.Unmarshal(catalog, &rows); err != nil {
		t.Fatal(err)
	}
	for key, words := range rows {
		if len(words) != 4 {
			t.Fatal(key)
		}
		for _, v := range words {
			if v == "" || strings.Contains(v, "�") {
				t.Fatal(key)
			}
		}
	}
	for _, lang := range []string{"de", "fr", "it", "es", "en"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", admin, nil)
		r.Header.Set("X-Tonkago-Language", lang)
		d := &delivery{}
		d.page(w, r)
		if !strings.Contains(w.Body.String(), `lang="`+lang+`"`) {
			t.Error(lang)
		}
	}
}

func FuzzProjection(f *testing.F) {
	f.Add([]byte(`{"bricks":[{"type":"hero","id":"a","data":{"title":"ok","private":"hidden"}}]}`))
	f.Fuzz(func(t *testing.T, raw []byte) {
		if len(raw) > 65536 {
			return
		}
		var m data
		if json.Unmarshal(raw, &m) != nil {
			return
		}
		doc := serialize(&bundle.Document{ID: 1}, []bundle.Editable{{Name: "areas:body", Type: "block", Data: m}}, policy{Fields: map[string][]string{"brick:hero": {"title"}}})
		for _, b := range doc["bricks"].([]data) {
			for k := range b["fields"].(data) {
				if k != "title" {
					t.Fatal("unexpected field")
				}
			}
		}
	})
}

type workflowFixture struct {
	*mailFixture
	saved int
}

func (m *workflowFixture) ObjectID(context.Context, bundle.Access, string) (int64, error) {
	return 1, nil
}
func (m *workflowFixture) ImportObject(_ context.Context, _ bundle.Access, _ bundle.ObjectImport, dry bool) (bundle.ObjectImportResult, error) {
	if !dry {
		m.saved++
	}
	return bundle.ObjectImportResult{ID: 42, Action: "create"}, nil
}
func (m *workflowFixture) SendMail(context.Context, site.EmailMessage) (site.EmailReceipt, error) {
	m.sent++
	return site.EmailReceipt{}, bundle.ErrInvalid
}
func TestWorkflowDeliveryFailure(t *testing.T) {
	m := &workflowFixture{mailFixture: &mailFixture{allowed: true}}
	d := New(Config{}).(*delivery)
	d.BindHost(m)
	p := policy{Actions: map[string]string{"notify": "create+email"}, Email: 7, Write: []string{"title"}}
	for _, dry := range []string{"true", "false"} {
		r := httptest.NewRequest("POST", "/actions/notify?dry_run="+dry, strings.NewReader(`{"data":{"title":"Test"},"variables":{}}`))
		r.SetPathValue("name", "notify")
		r.Header.Set("Content-Type", "application/json")
		result, status := d.writeObject(r, httptest.NewRecorder(), p, bundletest.UserAccess(t, 4, false), 0)
		if dry == "true" {
			if status != 200 || m.saved != 0 || m.sent != 0 {
				t.Fatal("dry run caused side effects", status)
			}
		} else if status != 201 || result.(data)["id"] != int64(42) || result.(data)["sent"] != false || m.saved != 1 || m.sent != 1 {
			t.Fatal("wrong partial result", result, status)
		}
	}
}
