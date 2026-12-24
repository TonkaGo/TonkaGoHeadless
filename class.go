package headless

import (
	"context"
	"slices"

	"github.com/TonkaGo/TonkaGoCore/bundle"
)

type classReader interface {
	ClassDetail(context.Context, bundle.Access, int64) (*bundle.ClassDetail, error)
}

func (d *delivery) validClass(ctx context.Context, a bundle.Access, p policy) bool {
	h, ok := d.host.(classReader)
	if !ok {
		return false
	}
	classes, e := d.host.Classes(ctx)
	if e != nil {
		return false
	}
	for _, c := range classes {
		if c.Key != p.Class {
			continue
		}
		detail, e := h.ClassDetail(ctx, a, c.ID)
		if e != nil || detail == nil || detail.Key != p.Class {
			return false
		}
		allowed := map[string]bool{}
		relations := map[string]bool{}
		for _, f := range detail.Fields {
			switch f.Type {
			case "relation", "relations":
				relations[f.Name] = !f.Localized
			case "input", "textarea", "number", "numeric", "checkbox", "boolean", "select", "date", "datetime", "time", "email":
				if !f.Localized && (!f.Locked || !slices.Contains(p.Write, f.Name)) {
					allowed[f.Name] = true
				}
			}
		}
		if len(p.Relations) > 8 {
			return false
		}
		for _, key := range p.Relations {
			if !relations[key] {
				return false
			}
		}
		for _, field := range slices.Concat(p.Read, p.Write) {
			if !allowed[field] {
				return false
			}
		}
		return true
	}
	return false
}
