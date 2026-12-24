package headless

import (
	"hash/maphash"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/TonkaGo/TonkaGoCore/bundle"
)

// Limits apply across all public delivery routes of one bundle instance.
type Limits struct {
	PerMinute  int
	Concurrent int
}

type bucket struct {
	tokens float64
	last   time.Time
}

type guard struct {
	mu     sync.Mutex
	keys   map[int64]int
	seed   maphash.Seed
	slots  [4096]bucket
	rate   float64
	active chan struct{}
	now    func() time.Time
}

func newGuard(l Limits) *guard {
	if l.PerMinute <= 0 {
		l.PerMinute = 120
	}
	if l.Concurrent <= 0 {
		l.Concurrent = 8
	}
	return &guard{keys: map[int64]int{}, seed: maphash.MakeSeed(), rate: float64(l.PerMinute), active: make(chan struct{}, l.Concurrent), now: time.Now}
}

// Fixed memory even with many distinct peers. Collisions share a quota.
// Clients without a known address share one as well.
func (g *guard) allow(ip netip.Addr) bool {
	ip = ip.Unmap()
	if ip.Is6() {
		ip = netip.PrefixFrom(ip, 64).Masked().Addr()
	}
	b := &g.slots[maphash.String(g.seed, ip.String())%uint64(len(g.slots))]
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	if b.last.IsZero() {
		b.tokens = g.rate
	} else {
		b.tokens = min(g.rate, b.tokens+now.Sub(b.last).Minutes()*g.rate)
	}
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// enter reserves one of the slots that a single key may hold. A key gets at
// most half of all slots, so that it cannot block the other applications.
func (g *guard) enter(key int64) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.keys[key] >= max(1, cap(g.active)/2) {
		return false
	}
	g.keys[key]++
	return true
}

func (g *guard) leave(key int64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.keys[key]--; g.keys[key] <= 0 {
		delete(g.keys, key)
	}
}

// clientAddress is the address of the caller. Behind a trusted proxy that is
// not r.RemoteAddr. The result is invalid when the address is unknown.
func (d *delivery) clientAddress(r *http.Request) netip.Addr {
	if h, ok := d.host.(bundle.ClientAddressHost); ok {
		ip, err := h.ClientAddress(r)
		if err != nil {
			return netip.Addr{}
		}
		return ip.Unmap()
	}
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{}
	}
	return peer.Addr().Unmap()
}

const maxNetworks = 20

// parseNetworks reads addresses and networks, separated by commas or spaces.
func parseNetworks(list string) ([]netip.Prefix, bool) {
	var out []netip.Prefix
	for _, item := range strings.FieldsFunc(list, func(r rune) bool { return r == ',' || unicode.IsSpace(r) }) {
		prefix, err := netip.ParsePrefix(item)
		if err != nil {
			ip, err := netip.ParseAddr(item)
			if err != nil || ip.Zone() != "" {
				return nil, false
			}
			ip = ip.Unmap()
			prefix = netip.PrefixFrom(ip, ip.BitLen())
		}
		// Callers are compared as plain IPv4, this prefix would never match.
		if prefix.Addr().Is4In6() {
			return nil, false
		}
		out = append(out, prefix.Masked())
	}
	return out, len(out) <= maxNetworks
}

// networkList is the stored form. An empty list allows every address.
func networkList(prefixes []netip.Prefix) string {
	items := make([]string, len(prefixes))
	for i, prefix := range prefixes {
		items[i] = prefix.String()
	}
	return strings.Join(items, ", ")
}

// inNetwork checks the networks of a key. An unknown address is outside, and
// a list that cannot be read allows nobody.
func inNetwork(networks string, ip netip.Addr) bool {
	if networks == "" {
		return true
	}
	prefixes, ok := parseNetworks(networks)
	return ok && ip.IsValid() && slices.ContainsFunc(prefixes, func(p netip.Prefix) bool { return p.Contains(ip) })
}
