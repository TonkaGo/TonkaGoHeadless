package headless

import (
	"bytes"
	"crypto/rand"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"net/http"
	"path"
	"strings"

	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoCore/site"
)

func (d *delivery) writeObject(r *http.Request, w http.ResponseWriter, p policy, a bundle.Access, id int64) (any, int) {
	var input struct {
		Data      data
		Variables data
	}
	if !decode(w, r, &input) || len(input.Data) == 0 || len(project(input.Data, p.Write)) != len(input.Data) {
		return nil, 400
	}
	ctx := r.Context()
	h, ok := d.host.(bundle.ObjectImportHost)
	if !ok {
		return nil, 503
	}
	workflow := p.Actions[r.PathValue("name")] == "create+email"
	if !workflow && input.Variables != nil {
		return nil, 400
	}
	var message site.EmailMessage
	if workflow {
		var code int
		message, code = d.prepareMail(r, p, a, input.Variables)
		if code != 200 {
			return nil, code
		}
	}
	row := bundle.ObjectImport{ClassKey: p.Class, ID: id, Data: input.Data}
	status := 200
	if id == 0 {
		row.Key = "api-" + rand.Text()
		row.ParentPath = p.Folder
		status = 201
	} else {
		o, e := d.host.GetObject(ctx, a, id)
		if e != nil || o == nil || o.ClassKey != p.Class || path.Dir(o.Path) != p.Folder {
			return nil, 404
		}
	}
	dry := r.URL.Query().Get("dry_run")
	if dry != "" && dry != "true" && dry != "false" {
		return nil, 400
	}
	result, err := h.ImportObject(ctx, a, row, dry == "true")
	if err != nil || len(result.Problems) > 0 {
		return nil, 422
	}
	if dry == "true" {
		return data{"dryRun": true, "action": result.Action}, 200
	}
	if workflow {
		_, err = d.host.SendMail(ctx, message)
		if err != nil {
			d.traffic.report(ctx, "POST.emails", 502)
		}
		return data{"id": result.ID, "sent": err == nil}, 201
	}
	return data{"id": result.ID}, status
}
func (d *delivery) upload(r *http.Request, w http.ResponseWriter, p policy, a bundle.Access) (any, int) {
	h, ok := d.host.(bundle.ImageImportHost)
	if !ok || !strings.HasPrefix(p.UploadFolder, "/") || p.UploadFolder == "/" || path.Clean(p.UploadFolder) != p.UploadFolder {
		return nil, 403
	}
	raw, status := readBody(w, r, 5<<20, transferTime)
	if status != http.StatusOK {
		return nil, status
	}
	c, format, e := image.DecodeConfig(bytes.NewReader(raw))
	if e != nil || (format != "png" && format != "jpeg") || c.Width <= 0 || c.Height <= 0 || c.Width > 8192 || c.Height > 8192 || c.Width*c.Height > 12000000 {
		return nil, 415
	}
	if _, _, e = image.Decode(bytes.NewReader(raw)); e != nil {
		return nil, 415
	}
	asset, e := h.ImportImage(r.Context(), a, bundle.ImageImport{Folder: p.UploadFolder, Filename: "api-" + rand.Text() + "." + format, Data: raw})
	if e != nil || asset == nil {
		return nil, 422
	}
	return data{"id": asset.ID}, 201
}
func (d *delivery) mail(r *http.Request, w http.ResponseWriter, p policy, a bundle.Access) (any, int) {
	var input struct{ Variables data }
	if !decode(w, r, &input) {
		return nil, 400
	}
	message, status := d.prepareMail(r, p, a, input.Variables)
	if status != 200 {
		return nil, status
	}
	if _, err := d.host.SendMail(r.Context(), message); err != nil {
		return nil, 502
	}
	return data{"sent": true}, 200
}
func (d *delivery) prepareMail(r *http.Request, p policy, a bundle.Access, variables data) (site.EmailMessage, int) {
	if len(project(variables, p.Variables)) != len(variables) {
		return site.EmailMessage{}, 400
	}
	for _, v := range variables {
		if s, ok := v.(string); !ok || strings.ContainsAny(s, "\r\n<>") {
			return site.EmailMessage{}, 400
		}
	}
	ctx := r.Context()
	h, ok := d.host.(bundle.MailHost)
	profiles, has := d.host.(bundle.MailProfileHost)
	if !ok || !has || p.Email <= 0 {
		return site.EmailMessage{}, 403
	}
	doc, err := h.MailDocument(ctx, a, p.Email)
	if err != nil || doc == nil || !doc.Published {
		return site.EmailMessage{}, 403
	}
	allowed, err := d.host.Can(ctx, a, bundle.KindDocument, doc.Path, bundle.RightPublish)
	if err != nil || !allowed {
		return site.EmailMessage{}, 403
	}
	profile, err := profiles.MailProfile(ctx, a, doc.SiteID, "")
	if err != nil {
		return site.EmailMessage{}, 403
	}
	return site.EmailMessage{DocumentID: p.Email, Profile: profile, Data: variables}, 200
}
