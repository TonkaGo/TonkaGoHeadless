package headless

import (
	"hash/maphash"
	"net/netip"
	"sync"
	"time"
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
	return &guard{seed: maphash.MakeSeed(), rate: float64(l.PerMinute), active: make(chan struct{}, l.Concurrent), now: time.Now}
}

// Fixed memory even with many distinct peers. Collisions share a quota.
func (g *guard) allow(remote string) bool {
	var key string
	if peer, err := netip.ParseAddrPort(remote); err == nil {
		ip := peer.Addr().Unmap()
		if ip.Is6() {
			ip = netip.PrefixFrom(ip, 64).Masked().Addr()
		}
		key = ip.String()
	}
	b := &g.slots[maphash.String(g.seed, key)%uint64(len(g.slots))]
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
