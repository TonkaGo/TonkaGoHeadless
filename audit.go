package headless

import (
	"net/http"
	"sync"
	"time"
)

// Never record caller-controlled paths, parameters, bodies or headers.
type traffic struct {
	mu   sync.Mutex
	rows [200]record
	next int
}
type record struct {
	Time         time.Time
	Route        string
	Status       int
	Milliseconds int64
}
type capture struct {
	http.ResponseWriter
	status int
}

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
