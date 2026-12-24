package headless

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
)

// Recompute after authorization so an unpublished document cannot yield a stale 304.
func respond(w http.ResponseWriter, r *http.Request, p policy, op operation, status int, result any) {
	if !p.Revalidate || op.method != "GET" || op.scope == "preview" || status != 200 {
		send(w, status, result)
		return
	}
	raw, err := json.Marshal(result)
	if err != nil {
		problem(w, 500)
		return
	}
	tag := fmt.Sprintf(`W/"%x"`, sha256.Sum256(raw))
	w.Header().Set("ETag", tag)
	w.Header().Set("Cache-Control", "private, no-cache, must-revalidate")
	w.Header().Add("Vary", "Authorization")
	if r.Header.Get("If-None-Match") == tag {
		w.WriteHeader(304)
		return
	}
	w.WriteHeader(200)
	_, _ = w.Write(raw)
}
