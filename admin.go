package headless

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"html/template"
	"io"
	"io/fs"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	tonkago "github.com/TonkaGo/TonkaGoCore"
	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoHeadless/migrations"
)

const admin = "/admin/plugins/headless"

//go:embed ui/*
var ui embed.FS

func (*delivery) Migrations() fs.FS { return migrations.FS }
func (*delivery) Manifest() tonkago.BundleManifest {
	m := tonkago.BundleManifest{Key: "headless", Name: "TonkaGoHeadless", Version: "0.1.0-beta.3", Permissions: []string{permissionManage}, PermissionCatalog: []tonkago.BundlePermission{{Key: permissionManage, Label: "Manage delivery applications"}}, Navigation: []tonkago.BundleNavigationItem{{Key: "headless", Label: "Headless", Icon: "api", Route: admin, Sidebar: true, Group: "structure"}}}
	for _, p := range []string{"", "/keys", "/explorer", "/logs", "/map", "/map.css", "/app.js", "/api"} {
		m.Routes = append(m.Routes, tonkago.BundleRoute{Method: "GET", Path: admin + p})
	}
	m.Routes = append(m.Routes, tonkago.BundleRoute{Method: "POST", Path: admin + "/api"})
	return m
}

type policy struct {
	// caller is the API key of this request, never stored.
	caller caller

	VisualOrigin             string
	InlineDrafts             bool
	Origins                  []string
	Revalidate               bool
	Relations                []string
	Actions                  map[string]string
	Enabled                  bool
	Reader                   int64
	Site, Language           string
	Documents, Assets, Files []int64
	Fields                   map[string][]string
	Scopes                   []string
	Class                    string
	Parent                   int64
	Folder                   string
	Read, Write              []string
	UploadFolder             string
	Email                    int64
	Variables                []string
}
type command struct {
	PerMinute          int
	Network            string
	Action, App, Label string
	Policy             policy
	Revision, ID       int64
	Scopes             []string
	Days               int
}

func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func problem(w http.ResponseWriter, status int) {
	send(w, status, map[string]string{"error": http.StatusText(status)})
}
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]) != "application/json" {
		return false
	}
	raw, status := readBody(w, r, 65536, transferTime)
	if status != http.StatusOK {
		return false
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	return dec.Decode(v) == nil && dec.Decode(new(any)) == io.EOF
}
func (d *delivery) AdminHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c := &capture{ResponseWriter: w, status: 200}
		d.manage(c, r)
		d.traffic.report(r.Context(), "management", c.status)
	})
}
func (d *delivery) manage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if d.host == nil {
		problem(w, 401)
		return
	}
	a, err := d.host.AccessFromRequest(r)
	if err != nil || !a.Valid() {
		problem(w, 401)
		return
	}
	if !a.Has(permissionManage) || a.IsSystem() {
		problem(w, 403)
		return
	}
	if r.Method == "GET" && (r.URL.Path == admin || r.URL.Path == admin+"/keys" || r.URL.Path == admin+"/explorer" || r.URL.Path == admin+"/logs" || r.URL.Path == admin+"/map") {
		d.page(w, r)
		return
	}
	if r.Method == "GET" && r.URL.Path == admin+"/map.css" {
		raw, e := ui.ReadFile("ui/map.css")
		if e != nil {
			problem(w, 500)
			return
		}
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
		_, _ = w.Write(raw)
		return
	}
	if r.Method == "GET" && r.URL.Path == admin+"/app.js" {
		mime := "text/javascript"
		data, e := ui.ReadFile("ui/app.js")
		if e != nil {
			problem(w, 500)
			return
		}
		w.Header().Set("Content-Type", mime+"; charset=utf-8")
		_, _ = w.Write(data)
		return
	}
	if r.URL.Path != admin+"/api" {
		problem(w, 404)
		return
	}
	db, ctx := d.host.DB(), r.Context()
	if r.Method == "GET" {
		var raw data
		err = db.QueryRow(ctx, `SELECT json_build_object('apps',(SELECT json_agg(a ORDER BY name) FROM headless_apps a),'keys',(SELECT json_agg(k) FROM (SELECT id,app,label,scopes,client_network,per_minute,expires,revoked,used FROM headless_keys ORDER BY id DESC) k))`).Scan(&raw)
		if err != nil {
			problem(w, 503)
			return
		}
		raw["admin"] = a.IsAdmin()
		raw["logs"] = d.traffic.recent()
		if a.IsAdmin() {
			classes, e := d.host.Classes(ctx)
			if e != nil {
				problem(w, 503)
				return
			}
			raw["classes"] = classes
		} else {
			restrict(raw, a)
		}
		routes := []data{}
		for _, op := range operations() {
			routes = append(routes, data{"method": op.method, "path": op.route, "scope": op.scope})
		}
		raw["routes"] = routes
		raw["asOf"] = time.Now().UTC()
		send(w, 200, raw)
		return
	}
	if r.Method != "POST" {
		problem(w, 405)
		return
	}
	var c command
	if !decode(w, r, &c) || !regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$").MatchString(c.App) {
		problem(w, 400)
		return
	}
	if !a.IsAdmin() {
		if status := d.managerMay(ctx, a, &c); status != 200 {
			problem(w, status)
			return
		}
	}
	switch c.Action {
	case "save":
		p := c.Policy
		if p.VisualOrigin != "" && !validOrigin(p.VisualOrigin) {
			problem(w, 400)
			return
		}
		for _, origin := range p.Origins {
			if !validOrigin(origin) {
				problem(w, 400)
				return
			}
		}
		for name, action := range p.Actions {
			if !regexp.MustCompile("^[a-z][a-z0-9_-]{0,63}$").MatchString(name) || !slices.Contains([]string{"create", "email", "upload", "create+email"}, action) {
				problem(w, 400)
				return
			}
		}
		if p.Enabled {
			reader, e := d.host.UserAccess(ctx, p.Reader)
			if e != nil || !validReader(reader, p.Reader) || p.Class != "" && !d.validClass(ctx, reader, p) || p.Site == "" || p.Language == "" {
				problem(w, 400)
				return
			}
		}
		sql := `INSERT INTO headless_apps(name,policy) VALUES($1,$2) ON CONFLICT DO NOTHING`
		args := []any{c.App, p}
		if c.Revision > 0 {
			sql = `UPDATE headless_apps SET policy=$2,revision=revision+1 WHERE name=$1 AND revision=$3`
			args = append(args, c.Revision)
		}
		tag, e := db.Exec(ctx, sql, args...)
		if e != nil || tag.RowsAffected() != 1 {
			problem(w, 409)
			return
		}
	case "issue":
		if c.PerMinute == 0 {
			c.PerMinute = 120
		}
		networks, valid := parseNetworks(c.Network)
		if !valid || c.PerMinute < 1 || c.PerMinute > 60000 {
			problem(w, 400)
			return
		}
		if c.Days < 1 || c.Days > 365 || len(c.Scopes) == 0 || c.Label == "" || len(c.Label) > 80 {
			problem(w, 400)
			return
		}
		expires := time.Now().AddDate(0, 0, c.Days)
		if slices.Contains(c.Scopes, "preview") {
			if len(c.Scopes) != 1 {
				problem(w, 400)
				return
			}
			expires = time.Now().Add(15 * time.Minute)
		}
		secret := "tg_" + rand.Text() + rand.Text()
		hash := sha256.Sum256([]byte(secret))
		tag, e := db.Exec(ctx, `INSERT INTO headless_keys(app,label,digest,scopes,created_by,expires,client_network,per_minute) SELECT name,$2,$3,$4,$5,$6,$7,$8 FROM headless_apps WHERE name=$1 AND policy->'Scopes' @> to_jsonb($4::text[])`, c.App, c.Label, hash[:], c.Scopes, a.UserID(), expires, networkList(networks), c.PerMinute)
		if e != nil || tag.RowsAffected() != 1 {
			problem(w, 400)
			return
		}
		send(w, 201, map[string]string{"key": secret})
		return
	case "limit":
		networks, valid := parseNetworks(c.Network)
		if !valid || c.PerMinute < 1 || c.PerMinute > 60000 {
			problem(w, 400)
			return
		}
		tag, e := db.Exec(ctx, `UPDATE headless_keys SET client_network=$3,per_minute=$4 WHERE app=$1 AND id=$2 AND NOT revoked`, c.App, c.ID, networkList(networks), c.PerMinute)
		if e != nil {
			problem(w, 503)
			return
		}
		if tag.RowsAffected() != 1 {
			problem(w, 404)
			return
		}
	case "revoke":
		tag, e := db.Exec(ctx, `UPDATE headless_keys SET revoked=true WHERE app=$1 AND id=$2`, c.App, c.ID)
		if e != nil || tag.RowsAffected() != 1 {
			problem(w, 404)
			return
		}
	default:
		problem(w, 400)
		return
	}
	send(w, 200, true)
}
func validReader(a bundle.Access, id int64) bool {
	return id > 0 && a.Valid() && a.UserID() == id && !a.IsAdmin() && !a.IsSystem()
}
func (d *delivery) authorize(r *http.Request, scope string) (policy, bundle.Access, int) {
	var p policy
	var a bundle.Access
	key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer tg_")
	if !ok || len(key) != 52 || len(r.Header.Values("Authorization")) != 1 || d.host == nil {
		return p, a, 401
	}
	hash := sha256.Sum256([]byte("tg_" + key))
	var scopes []string
	var network string
	var who caller
	ctx := r.Context()
	err := d.host.DB().QueryRow(ctx, `SELECT k.id,k.app,k.label,k.scopes,a.policy,k.client_network FROM headless_keys k JOIN headless_apps a ON a.name=k.app WHERE k.digest=$1 AND NOT k.revoked AND k.expires>now()`, hash[:]).Scan(&who.key, &who.app, &who.label, &scopes, &p, &network)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return p, a, 503
	}
	if err != nil {
		return p, a, 401
	}
	p.caller = who
	if !inNetwork(network, d.clientAddress(r)) {
		return p, a, 403
	}
	if scope == "action" {
		scope = p.Actions[r.PathValue("name")]
		if scope == "" {
			return p, a, 403
		}
	}
	for _, step := range strings.Split(scope, "+") {
		if !p.Enabled || !slices.Contains(scopes, step) || !slices.Contains(p.Scopes, step) {
			return p, a, 403
		}
	}
	tag, err := d.host.DB().Exec(ctx, `UPDATE headless_keys SET
 requests=CASE WHEN period IS NULL OR period<=now()-interval '1 minute' THEN 1 ELSE requests+1 END,
 period=CASE WHEN period IS NULL OR period<=now()-interval '1 minute' THEN now() ELSE period END,
 used=now() WHERE id=$1 AND NOT revoked AND expires>now() AND
 (period IS NULL OR period<=now()-interval '1 minute' OR requests<per_minute)`, who.key)
	if err != nil {
		return p, a, 503
	}
	if tag.RowsAffected() != 1 {
		return p, a, 429
	}
	a, err = d.host.UserAccess(ctx, p.Reader)
	if err != nil || !validReader(a, p.Reader) {
		return p, a, 403
	}
	return p, a, 200
}

//go:embed translations/studio.json
var catalog []byte

func (*delivery) Labels() map[string]map[string]string {
	var rows map[string][4]string
	if json.Unmarshal(catalog, &rows) != nil {
		return nil
	}
	out := map[string]map[string]string{}
	for i, lang := range []string{"de", "fr", "it", "es"} {
		out[lang] = map[string]string{}
		for key, row := range rows {
			out[lang][key] = row[i]
		}
	}
	return out
}
func (d *delivery) page(w http.ResponseWriter, r *http.Request) {
	lang := r.Header.Get("X-Tonkago-Language")
	dict := d.Labels()[lang]
	if dict == nil {
		lang = "en"
	}
	t, e := template.ParseFS(ui, "ui/index.html")
	if e != nil {
		problem(w, 500)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = t.Execute(w, data{"Lang": lang, "Labels": dict})
}
