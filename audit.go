package headless

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Never record caller-controlled paths, parameters, bodies or headers.
type traffic struct {
	reports map[reportKey]reportWindow
	mu      sync.Mutex
	rows    [200]record
	next    int
}
type record struct {
	// App, Key and Label name the API key, never its secret.
	App          string
	Key          int64
	Label        string
	Time         time.Time
	Route        string
	Status       int
	Milliseconds int64
}
type capture struct {
	http.ResponseWriter
	status int
	caller caller
}

// caller is the API key of a request, known once its secret matched.
type caller struct {
	app   string
	key   int64
	label string
}

// Unwrap lets http.ResponseController reach the connection.
func (c *capture) Unwrap() http.ResponseWriter { return c.ResponseWriter }

func (c *capture) WriteHeader(status int) { c.status = status; c.ResponseWriter.WriteHeader(status) }
func (t *traffic) append(row record) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.rows[t.next%len(t.rows)] = row
	t.next++
}
func (t *traffic) recent() []record {
	t.mu.Lock()
	defer t.mu.Unlock()
	rows := []record{}
	for i := t.next - 1; i >= 0 && len(rows) < len(t.rows); i-- {
		rows = append(rows, t.rows[i%len(t.rows)])
	}
	return rows
}

// Use fixed operation names only. Request paths, query strings, bodies and
// credentials must never become log fields or rate-limit keys.
func operationName(r *http.Request) string {
	for _, op := range operations() {
		if r.Pattern == "/b/headless/v1/api/"+op.route && r.Method == op.method {
			return op.method + "." + strings.ReplaceAll(strings.Split(op.route, "/")[0], "-", "_")
		}
	}
	switch r.Pattern {
	case "/b/headless/v1/documents/{id}":
		return "identity.id"
	case "/b/headless/v1/resolve":
		return "identity.resolve"
	}
	return "delivery"
}

type reportKey struct {
	op     string
	status int
}
type reportWindow struct {
	next    time.Time
	skipped int
}

func (t *traffic) report(ctx context.Context, op string, status int) {
	if status < 400 {
		return
	}
	key := reportKey{op, status}
	now := time.Now()
	t.mu.Lock()
	if t.reports == nil {
		t.reports = make(map[reportKey]reportWindow)
	}
	window := t.reports[key]
	if now.Before(window.next) {
		window.skipped++
		t.reports[key] = window
		t.mu.Unlock()
		return
	}
	t.reports[key] = reportWindow{next: now.Add(10 * time.Second)}
	t.mu.Unlock()
	level := slog.LevelWarn
	if status >= 500 {
		level = slog.LevelError
	}
	slog.Log(ctx, level, "Headless API request failed", "bundle", "headless", "operation", op, "error_type", fmt.Sprintf("HTTP_%d", status), "count", window.skipped+1)
}
