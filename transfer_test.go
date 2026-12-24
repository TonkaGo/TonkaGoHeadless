package headless

import (
	"bytes"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/TonkaGo/TonkaGoCore/bundle"
)

// proxied is a host behind a trusted proxy.
type proxied struct{ bundle.Host }

func (proxied) ClientAddress(r *http.Request) (netip.Addr, error) {
	ip, err := netip.ParseAddr(r.Header.Get("X-Forwarded-For"))
	if err != nil {
		return ip, errors.New("unknown address")
	}
	return ip, nil
}

func visitor(address string) *http.Request {
	r := from("10.0.0.2:443")
	r.Header.Set("X-Forwarded-For", address)
	return r
}

func TestVisitorsBehindProxyHaveOwnLimits(t *testing.T) {
	d := New(Config{Limits: Limits{PerMinute: 1}}).(*delivery)
	d.BindHost(proxied{})
	call := func(address string) int {
		w := httptest.NewRecorder()
		d.lookup(true)(w, visitor(address))
		return w.Code
	}
	for _, step := range []struct {
		address string
		want    int
	}{{"192.0.2.1", 404}, {"192.0.2.1", 429}, {"192.0.2.2", 404}, {"unknown", 404}, {"nonsense", 429}} {
		if code := call(step.address); code != step.want {
			t.Errorf("%s = %d, want %d", step.address, code, step.want)
		}
	}
}

func TestKeyNetworkUsesVisitorAddress(t *testing.T) {
	d := &delivery{host: proxied{}}
	for _, test := range []struct {
		network, address string
		want             bool
	}{
		{"", "unknown", true},
		{"192.0.2.0/24", "192.0.2.9", true},
		{"192.0.2.9/32", "::ffff:192.0.2.9", true},
		{"192.0.2.9/32", "192.0.2.10", false},
		{"2001:db8::/32", "2001:db8::1", true},
		{"10.0.0.0/8", "192.0.2.9", false}, // the proxy is inside, the visitor is not
		{"0.0.0.0/0", "unknown", false},
		{"broken", "192.0.2.9", false},
		{"198.51.100.0/24, 192.0.2.9/32", "192.0.2.9", true},
		{"198.51.100.0/24, broken", "198.51.100.1", false},
	} {
		if got := inNetwork(test.network, d.clientAddress(visitor(test.address))); got != test.want {
			t.Errorf("%+v = %v", test, got)
		}
	}
}

func TestOneKeyCannotTakeAllSlots(t *testing.T) {
	g := newGuard(Limits{Concurrent: 4})
	for i, step := range []struct {
		key  int64
		want bool
	}{{1, true}, {1, true}, {1, false}, {2, true}} {
		if g.enter(step.key) != step.want {
			t.Fatal("a key gets half of the slots, step", i)
		}
	}
	g.leave(1)
	if !g.enter(1) {
		t.Fatal("slot not released")
	}
	g.leave(1)
	g.leave(1)
	g.leave(2)
	if len(g.keys) != 0 {
		t.Fatal(g.keys)
	}
	if single := newGuard(Limits{Concurrent: 1}); !single.enter(1) {
		t.Fatal("a single slot must stay usable")
	}
}

func TestSlowBodyEnds(t *testing.T) {
	status := make(chan int, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, code := readBody(&capture{ResponseWriter: w}, r, 100, 200*time.Millisecond)
		status <- code
		if code == http.StatusOK {
			// Longer than the deadline: it must not end the later work.
			select {
			case <-r.Context().Done():
				t.Error("request ended after its body")
			case <-time.After(400 * time.Millisecond):
			}
		}
		w.WriteHeader(code)
	}))
	defer srv.Close()
	for body, want := range map[string]int{"complete": 200, strings.Repeat("x", 101): 413} {
		res, err := srv.Client().Post(srv.URL, "text/plain", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if code := <-status; code != want || res.StatusCode != want {
			t.Errorf("%d bytes = %d, %d", len(body), code, res.StatusCode)
		}
	}
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if _, err := io.WriteString(conn, "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\nslow"); err != nil {
		t.Fatal(err)
	}
	select {
	case code := <-status:
		if code != http.StatusRequestTimeout {
			t.Errorf("slow body = %d", code)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a slow body holds its slot")
	}
}

func TestUnreadFileEnds(t *testing.T) {
	done := make(chan struct{}, 1)
	raw := bytes.Repeat([]byte("x"), 32<<20)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeFile(&capture{ResponseWriter: w}, raw, 300*time.Millisecond)
		done <- struct{}{}
	}))
	defer srv.Close()
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if _, err := io.WriteString(conn, "GET / HTTP/1.1\r\nHost: x\r\n\r\n"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("an unread file holds its slot")
	}
}
