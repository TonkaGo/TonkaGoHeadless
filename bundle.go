// Package headless exposes explicitly selected document identities.
package headless

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"slices"
	"strconv"
	"time"

	tonkago "github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle"
)

type Config struct {
	// PrivateFile resolves opaque IDs under the supplied reader's rights.
	// Return nil for inaccessible files. Never resolve public asset paths here.
	PrivateFile    func(context.Context, bundle.Access, int64) []byte
	Webhook        Webhook
	Limits         Limits
	ReaderID       int64
	Site, Language string
	DocumentIDs    []int64
}
type delivery struct {
	traffic traffic
	guard   *guard
	cfg     Config
	host    bundle.Host
}

func Bundle() tonkago.Bundle { return New(Config{}) }
func New(c Config) tonkago.Bundle {
	c.DocumentIDs = slices.Clone(c.DocumentIDs)
	c.Webhook.Documents = slices.Clone(c.Webhook.Documents)
	return &delivery{cfg: c, guard: newGuard(c.Limits)}
}
func (d *delivery) BindHost(h bundle.Host) { d.host = h }
func (d *delivery) PublicRoutes() []bundle.PublicRoute {
	return append(d.privateRoutes(), []bundle.PublicRoute{
		{Method: "GET", Path: "/v1/documents/{id}", Handler: d.lookup(true)},
		{Method: "GET", Path: "/v1/resolve", Handler: d.lookup(false)},
	}...)
}

type identity struct {
	ID       int64  `json:"id"`
	Path     string `json:"path"`
	Language string `json:"language"`
}

func (d *delivery) protect(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		log := &capture{ResponseWriter: w, status: 200}
		w = log
		defer func() {
			d.traffic.report(r.Context(), operationName(r), log.status)
			d.traffic.append(record{App: log.caller.app, Key: log.caller.key, Label: log.caller.label, Time: start.UTC(), Route: r.Pattern, Status: log.status, Milliseconds: time.Since(start).Milliseconds()})
		}()
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		fail := func(status int, msg string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
		}
		if !d.guard.allow(d.clientAddress(r)) {
			w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(60/d.guard.rate))))
			fail(429, "rate_limited")
			return
		}
		select {
		case d.guard.active <- struct{}{}:
			defer func() { <-d.guard.active }()
		default:
			w.Header().Set("Retry-After", "1")
			fail(503, "unavailable")
			return
		}
		next(w, r)
	}
}
func (d *delivery) lookup(byID bool) http.HandlerFunc {
	return d.protect(func(w http.ResponseWriter, r *http.Request) {
		fail := func(code int, msg string) { send(w, code, map[string]string{"error": msg}) }
		deny := func() { fail(404, "not_found") }
		c := d.cfg
		if c.ReaderID <= 0 || c.Site == "" || c.Language == "" || len(c.DocumentIDs) == 0 {
			deny()
			return
		}
		var id int64
		var path string
		if byID {
			n, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
			if err != nil || n <= 0 {
				fail(400, "invalid_input")
				return
			}
			if !slices.Contains(c.DocumentIDs, n) {
				deny()
				return
			}
			id = n
		} else {
			q := r.URL.Query()
			path = q.Get("path")
			if len(q["path"]) != 1 || path == "" || path[0] != '/' {
				fail(400, "invalid_input")
				return
			}
		}
		it, ok := d.host.(bundle.DocumentIterator)
		if !ok {
			fail(503, "unavailable")
			return
		}
		access, err := d.host.UserAccess(r.Context(), c.ReaderID)
		if err != nil || !access.Valid() || access.IsAdmin() || access.IsSystem() || access.UserID() != c.ReaderID {
			deny()
			return
		}
		published := true
		filter := bundle.DocumentFilter{Published: &published, SiteKey: c.Site, Language: c.Language, Type: "document"}
		var result identity
		err = it.EachDocument(r.Context(), access, filter, func(doc bundle.Document) bool {
			if !doc.Published || doc.Type != "document" || doc.Language != c.Language || doc.SiteKey != c.Site || !slices.Contains(c.DocumentIDs, doc.ID) {
				return true
			}
			if (byID && doc.ID == id) || (!byID && doc.Path == path) {
				result = identity{doc.ID, doc.Path, doc.Language}
				return false
			}
			return true
		})
		if err != nil {
			fail(503, "unavailable")
			return
		}
		if result.ID <= 0 {
			deny()
			return
		}
		_ = json.NewEncoder(w).Encode(result)
	})
}
