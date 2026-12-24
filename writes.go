package headless

import (
	"bytes"
	"crypto/rand"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"path"
	"strings"

	"github.com/TonkaGo/TonkaGoCore/bundle"
	"github.com/TonkaGo/TonkaGoCore/site"
)

func (d *delivery) writeObject(r *http.Request, w http.ResponseWriter, p policy, a bundle.Access, id int64) (any, int) {
	var input struct{ Data data }
	if !decode(w, r, &input) || len(input.Data) == 0 || len(project(input.Data, p.Write)) != len(input.Data) {
		return nil, 400
	}
	ctx := r.Context()
	h, ok := d.host.(bundle.ObjectImportHost)
	if !ok {
		return nil, 503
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
	return data{"id": result.ID}, status
}
func (d *delivery) upload(r *http.Request, w http.ResponseWriter, p policy, a bundle.Access) (any, int) {
	h, ok := d.host.(bundle.ImageImportHost)
	if !ok || !strings.HasPrefix(p.UploadFolder, "/") || p.UploadFolder == "/" || path.Clean(p.UploadFolder) != p.UploadFolder {
		return nil, 403
	}
	raw, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 5<<20))
	if e != nil {
		return nil, 413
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
	if !decode(w, r, &input) || len(project(input.Variables, p.Variables)) != len(input.Variables) {
		return nil, 400
	}
	for _, v := range input.Variables {
		if s, ok := v.(string); ok && strings.ContainsAny(s, "\r\n<>") {
			return nil, 400
		}
	}
	ctx := r.Context()
	h, ok := d.host.(bundle.MailHost)
	profiles, has := d.host.(bundle.MailProfileHost)
	if !ok || !has || p.Email <= 0 {
		return nil, 403
	}
	doc, err := h.MailDocument(ctx, a, p.Email)
	if err != nil || doc == nil || !doc.Published {
		return nil, 403
	}
	allowed, err := d.host.Can(ctx, a, bundle.KindDocument, doc.Path, bundle.RightPublish)
	if err != nil || !allowed {
		return nil, 403
	}
	profile, err := profiles.MailProfile(ctx, a, doc.SiteID, "")
	if err != nil {
		return nil, 403
	}
	if _, err = d.host.SendMail(ctx, site.EmailMessage{DocumentID: p.Email, Profile: profile, Data: input.Variables}); err != nil {
		return nil, 502
	}
	return data{"sent": true}, 200
}
