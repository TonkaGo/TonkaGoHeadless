package headless

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoCore/bundle/bundletest"
)

func TestBurst(t *testing.T) {
	d := New(Config{ReaderID: 7, Site: "shop", Language: "en", DocumentIDs: []int64{3}, Limits: Limits{Concurrent: 32}}).(*delivery)
	d.BindHost(&reader{access: bundletest.UserAccess(t, 7, false), doc: bundle.Document{ID: 3, Path: "/about", Language: "en", SiteKey: "shop", Type: "document", Published: true}})
	now := time.Now()
	d.guard.now = func() time.Time { return now }
	mux := http.NewServeMux()
	for _, route := range d.PublicRoutes() {
		mux.Handle("/b/headless"+route.Path, route.Handler)
	}
	srv := httptest.NewServer(mux)
	defer srv.Close()
	client := srv.Client()
	client.Timeout = 5 * time.Second
	request := func(i int) int {
		path := "/b/headless/v1/documents/3"
		if i%2 == 1 {
			path = "/b/headless/v1/resolve?path=/about"
		}
		req, err := http.NewRequest(http.MethodGet, srv.URL+path, nil)
		if err != nil {
			t.Error(err)
			return 0
		}
		req.Header.Set("X-Forwarded-For", "192.0.2."+strconv.Itoa(i%250))
		res, err := client.Do(req)
		if err != nil {
			t.Error(err)
			return 0
		}
		defer func() {
			if err := res.Body.Close(); err != nil {
				t.Error(err)
			}
		}()
		body, err := io.ReadAll(res.Body)
		if err != nil || res.Header.Get("Cache-Control") != "no-store" {
			t.Error("response", err)
		}
		if res.StatusCode == 429 && (res.Header.Get("Retry-After") != "1" || string(body) != "{\"error\":\"rate_limited\"}\n") {
			t.Error("unexpected rate response")
		}
		return res.StatusCode
	}
	const n = 3000
	codes := make(chan int, n)
	var workers sync.WaitGroup
	for worker := range 32 {
		workers.Go(func() {
			for i := worker; i < n; i += 32 {
				codes <- request(i)
			}
		})
	}
	workers.Wait()
	close(codes)
	counts := map[int]int{}
	for code := range codes {
		counts[code]++
	}
	t.Log(counts)
	if counts[200] != 120 || counts[429] != n-120 {
		t.Fatal(counts)
	}
	now = now.Add(time.Second)
	if request(0) != 200 || request(1) != 200 || request(2) != 429 {
		t.Fatal("refill")
	}
}
func TestBusy(t *testing.T) {
	d := New(Config{Limits: Limits{Concurrent: 1}}).(*delivery)
	d.guard.active <- struct{}{}
	call := func() int {
		w := httptest.NewRecorder()
		d.lookup(true)(w, httptest.NewRequest("GET", "/", nil))
		return w.Code
	}
	if call() != 503 {
		t.Fatal("busy")
	}
	<-d.guard.active
	if call() != 404 || len(d.guard.active) != 0 {
		t.Fatal("slot not released")
	}
}
func from(remote string) *http.Request {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = remote
	return r
}

func TestPeerGrouping(t *testing.T) {
	for _, peers := range [][2]string{{"[2001:db8::1]:1", "[2001:db8::2]:2"}, {"[::ffff:192.0.2.1]:3", "192.0.2.1:4"}, {"", "invalid"}} {
		d := &delivery{}
		g := newGuard(Limits{PerMinute: 1})
		if !g.allow(d.clientAddress(from(peers[0]))) || g.allow(d.clientAddress(from(peers[1]))) {
			t.Fatal(peers)
		}
	}
}

func TestRealTimeRecovery(t *testing.T) {
	g := newGuard(Limits{PerMinute: 60})
	peer := netip.MustParseAddr("192.0.2.1")
	for i := range 60 {
		if !g.allow(peer) {
			t.Fatal(i)
		}
	}
	if g.allow(peer) {
		t.Fatal("expected throttle")
	}
	time.Sleep(1050 * time.Millisecond)
	if !g.allow(peer) {
		t.Fatal("quota failed to recover")
	}
}
