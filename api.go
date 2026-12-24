package headless

import (
	"encoding/json"
	"net/http"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/TonkaGo/TonkaGoCore/bundle"
)

type data = map[string]any
type operation struct{ method, route, scope string }

func operations() []operation {
	return []operation{
		{"POST", "actions/{name}", "action"},
		{"GET", "documents/{id}", "documents"}, {"GET", "resolve", "documents"}, {"GET", "documents", "documents"}, {"GET", "navigation", "documents"}, {"GET", "sitemap", "documents"}, {"GET", "preview/{id}", "preview"},
		{"GET", "files/{id}", "files"}, {"GET", "schema", "schema"}, {"GET", "assets/{id}", "assets"}, {"GET", "assets", "assets"}, {"POST", "assets", "upload"},
		{"GET", "objects", "objects"}, {"GET", "objects/{id}", "objects"}, {"POST", "objects", "create"}, {"PATCH", "objects/{id}", "update"}, {"POST", "emails", "email"},
	}
}
func (d *delivery) privateRoutes() []bundle.PublicRoute {
	routes := []bundle.PublicRoute{}
	// Core registers paths on ServeMux without a method prefix.
	seen := map[string]bool{}
	for _, op := range operations() {
		if seen[op.route] {
			continue
		}
		seen[op.route] = true
		routes = append(routes, bundle.PublicRoute{Path: "/v1/api/" + op.route, Handler: d.protect(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Add("Vary", "Origin")
			if r.Method == "OPTIONS" {
				d.preflight(w, r)
				return
			}
			for _, candidate := range operations() {
				if candidate.method != r.Method || candidate.route != op.route {
					continue
				}
				p, a, status := d.authorize(r, candidate.scope)
				if log, ok := w.(*capture); ok {
					log.caller = p.caller
				}
				if status == 429 {
					w.Header().Set("Retry-After", "60")
				}
				if status != 200 {
					problem(w, status)
					return
				}
				if !d.guard.enter(p.caller.key) {
					w.Header().Set("Retry-After", "1")
					problem(w, 503)
					return
				}
				defer d.guard.leave(p.caller.key)
				if !allowedOrigin(r, p) {
					problem(w, 403)
					return
				}
				if origin := r.Header.Get("Origin"); origin != "" {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Access-Control-Expose-Headers", "ETag")
				}
				if candidate.scope == "files" {
					id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
					if err != nil || id <= 0 || !slices.Contains(p.Files, id) || d.cfg.PrivateFile == nil {
						problem(w, 404)
						return
					}
					raw := d.cfg.PrivateFile(r.Context(), a, id)
					if len(raw) == 0 || len(raw) > 5<<20 {
						problem(w, 404)
						return
					}
					w.Header().Set("Content-Type", "application/octet-stream")
					w.Header().Set("Content-Disposition", "attachment")
					w.Header().Set("Content-Security-Policy", "sandbox")
					writeFile(w, raw, transferTime)
					return
				}
				result, status := d.execute(r, w, p, a, candidate)
				if status >= 400 {
					problem(w, status)
					return
				}
				respond(w, r, p, candidate, status, result)
				return
			}
			problem(w, 405)
		})})
	}
	return routes
}
func project(m data, fields []string) data {
	out := data{}
	for _, k := range fields {
		switch v := m[k].(type) {
		case json.Number, string, float64, bool, int, int64:
			out[k] = v
		}
	}
	return out
}
func serialize(doc *bundle.Document, values []bundle.Editable, p policy) data {
	fields := data{}
	bricks := []data{}
	for _, v := range values {
		if v.Type == "block" && strings.HasPrefix(v.Name, "areas:") {
			rows, _ := v.Data["bricks"].([]any)
			for _, item := range rows {
				row, _ := item.(data)
				kind, _ := row["type"].(string)
				id, _ := row["id"].(string)
				allowed, ok := p.Fields["brick:"+kind]
				if !ok || kind == "" || id == "" {
					continue
				}
				raw, _ := row["data"].(data)
				bricks = append(bricks, data{"area": strings.TrimPrefix(v.Name, "areas:"), "type": kind, "id": id, "fields": project(raw, allowed)})
			}
		} else if allowed, ok := p.Fields[v.Name]; ok {
			switch v.Type {
			case "input", "textarea", "wysiwyg", "select", "link", "image":
				fields[v.Name] = project(v.Data, allowed)
			}
		}
	}
	return data{"id": doc.ID, "path": doc.Path, "language": doc.Language, "fields": fields, "bricks": bricks, "seo": data{"title": doc.SeoTitle, "description": doc.SeoDescription}}
}
func allowedDoc(doc *bundle.Document, p policy) bool {
	return doc != nil && doc.Type == "document" && doc.Published && doc.SiteKey == p.Site && doc.Language == p.Language && slices.Contains(p.Documents, doc.ID)
}
func (d *delivery) execute(r *http.Request, w http.ResponseWriter, p policy, a bundle.Access, op operation) (any, int) {
	ctx := r.Context()
	if dry, exists := r.URL.Query()["dry_run"]; exists {
		scope := op.scope
		if scope == "action" {
			scope = p.Actions[r.PathValue("name")]
		}
		if len(dry) != 1 || (dry[0] != "true" && dry[0] != "false") || (scope != "create" && scope != "update" && scope != "create+email") {
			return nil, 400
		}
	}
	if op.scope == "action" {
		op.scope = p.Actions[r.PathValue("name")]
		switch op.scope {
		case "create", "create+email":
			op.scope = "create"
			op.route = "objects"
		case "upload":
			return d.upload(r, w, p, a)
		case "email":
			return d.mail(r, w, p, a)
		default:
			return nil, 403
		}
	}
	id, parseErr := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if strings.Contains(op.route, "{id}") && (parseErr != nil || id <= 0) {
		return nil, 400
	}
	page := 1
	if q := r.URL.Query().Get("page"); q != "" {
		page, _ = strconv.Atoi(q)
		if page < 1 || page > 10000 {
			return nil, 400
		}
	}
	yes := true
	switch op.route {
	case "schema":
		return data{"class": p.Class, "read": p.Read, "write": p.Write, "fields": p.Fields}, 200
	case "documents", "navigation", "sitemap":
		out := []data{}
		if len(p.Documents) == 0 {
			return out, 200
		}
		allowed := make(map[int64]bool, len(p.Documents))
		for _, n := range p.Documents {
			allowed[n] = true
		}
		skip := (page - 1) * 50
		err := bundle.EachDocument(ctx, d.host, a, bundle.DocumentFilter{Type: bundle.DocumentTypeDocument, Published: &yes, SiteKey: p.Site, Language: p.Language}, func(doc bundle.Document) bool {
			if !allowed[doc.ID] || !allowedDoc(&doc, p) {
				return true
			}
			if skip > 0 {
				skip--
				return true
			}
			out = append(out, data{"id": doc.ID, "path": doc.Path, "language": doc.Language, "label": doc.NavName})
			return len(out) < 50
		})
		if err != nil {
			return nil, 503
		}
		return out, 200
	case "documents/{id}", "preview/{id}", "resolve":
		h, ok := d.host.(bundle.PublishedContentHost)
		if !ok {
			return nil, 503
		}
		target := ""
		if op.route == "resolve" {
			target = r.URL.Query().Get("path")
			if !strings.HasPrefix(target, "/") || len(r.URL.Query()["path"]) != 1 {
				return nil, 400
			}
		} else if !slices.Contains(p.Documents, id) {
			return nil, 404
		}
		doc, values, err := h.PublishedDocument(ctx, a, id, target)
		if err != nil || !allowedDoc(doc, p) {
			return nil, 404
		}
		if op.scope == "preview" {
			allowed, e := d.host.Can(ctx, a, bundle.KindDocument, doc.Path, bundle.RightSave)
			if e != nil || !allowed {
				return nil, 403
			}
			values, err = d.host.DocumentEditables(ctx, a, id)
			if err != nil {
				return nil, 404
			}
		}
		return serialize(doc, values, p), 200
	case "assets", "assets/{id}":
		if op.scope == "upload" {
			return d.upload(r, w, p, a)
		}
		out := []data{}
		for i, n := range p.Assets {
			if id != 0 && n != id || id == 0 && i/50 != page-1 {
				continue
			}
			asset, e := d.host.GetAsset(ctx, a, n)
			if e != nil || asset == nil || asset.Type == "folder" {
				continue
			}
			item := data{"id": n, "filename": asset.Filename, "mime": asset.MimeType, "width": asset.Width, "height": asset.Height}
			if id != 0 {
				return item, 200
			}
			out = append(out, item)
		}
		if id != 0 {
			return nil, 404
		}
		return out, 200
	case "emails":
		return d.mail(r, w, p, a)
	}
	if !d.validClass(ctx, a, p) || p.Class == "" || p.Parent <= 0 || !strings.HasPrefix(p.Folder, "/") || path.Clean(p.Folder) != p.Folder {
		return nil, 403
	}
	folders, ok := d.host.(bundle.ObjectImportHost)
	if !ok {
		return nil, 503
	}
	folderID, err := folders.ObjectID(ctx, a, p.Folder)
	if err != nil || folderID != p.Parent {
		return nil, 403
	}
	if op.scope == "create" || op.scope == "update" {
		return d.writeObject(r, w, p, a, id)
	}
	render := renderer(p, func(id int64) (*bundle.Object, error) { return d.host.GetObject(ctx, a, id) })
	if id > 0 {
		o, e := d.host.GetObject(ctx, a, id)
		if e != nil || o == nil || !o.Published || o.ClassKey != p.Class || path.Dir(o.Path) != p.Folder {
			return nil, 404
		}
		return render(*o), 200
	}
	rows, e := d.host.ListObjects(ctx, a, bundle.ObjectFilter{ParentID: &p.Parent, ClassKey: p.Class, Published: &yes, Page: page, PerPage: 50})
	if e != nil {
		return nil, 503
	}
	out := []data{}
	for _, o := range rows.Items {
		if o.Published && o.ClassKey == p.Class && path.Dir(o.Path) == p.Folder {
			out = append(out, render(o))
		}
	}
	return out, 200
}
