package headless

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
)

func validOrigin(s string) bool {
	u, e := url.Parse(s)
	return e == nil && u.Scheme == "https" && u.Hostname() != "" && s == "https://"+u.Host && u.User == nil && len(s) < 256 && !strings.ContainsAny(s, "*,%")
}
func allowedOrigin(r *http.Request, p policy) bool {
	origins := r.Header.Values("Origin")
	return len(origins) == 0 || (len(origins) == 1 && validOrigin(origins[0]) && slices.Contains(p.Origins, origins[0]))
}

// A preflight carries no key. Repeat the exact match against the key's app before execution.
func (d *delivery) preflight(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	var ok bool
	if !validOrigin(origin) || len(r.Header.Values("Origin")) != 1 || d.host.DB().QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM headless_apps WHERE policy->>'Enabled'='true' AND policy->'Origins' @> jsonb_build_array($1::text))`, origin).Scan(&ok) != nil || !ok {
		problem(w, 403)
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH")
	w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, If-None-Match")
	w.WriteHeader(204)
}
