package headless

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"slices"

	"github.com/TonkaGo/TonkaGoCore/bundle"
)

const permissionManage = "headless.manage"

// A key acts with the rights of the reader, which can exceed those of the
// person who manages the application. Users with headless.manage therefore
// choose only published content that they may view themselves, switch an
// application off and revoke keys. Everything else stays with administrators.

// restrict removes the applications of other websites from the overview.
func restrict(raw data, a bundle.Access) {
	visible := map[string]bool{}
	apps, _ := raw["apps"].([]any)
	raw["apps"] = slices.DeleteFunc(apps, func(item any) bool {
		app, _ := item.(data)
		name, _ := app["name"].(string)
		rules, _ := app["policy"].(data)
		site, _ := rules["Site"].(string)
		visible[name] = a.HasSiteKey(permissionManage, site)
		return !visible[name]
	})
	keys, _ := raw["keys"].([]any)
	raw["keys"] = slices.DeleteFunc(keys, func(item any) bool {
		key, _ := item.(data)
		name, _ := key["app"].(string)
		return !visible[name]
	})
	logs, _ := raw["logs"].([]record)
	raw["logs"] = slices.DeleteFunc(logs, func(row record) bool { return !visible[row.App] })
}

// managerMay checks a command of a user who is not an administrator.
func (d *delivery) managerMay(ctx context.Context, a bundle.Access, c *command) int {
	if c.Action != "save" && c.Action != "revoke" {
		return 403
	}
	var was policy
	var revision int64
	err := d.host.DB().QueryRow(ctx, `SELECT policy,revision FROM headless_apps WHERE name=$1`, c.App).Scan(&was, &revision)
	if errors.Is(err, sql.ErrNoRows) {
		return 403
	}
	if err != nil {
		return 503
	}
	if !a.HasSiteKey(permissionManage, was.Site) {
		return 403
	}
	if c.Action == "revoke" {
		return 200
	}
	// The update checks the revision again, so was is what it replaces.
	if c.Revision != revision {
		return 409
	}
	return d.managerChange(ctx, a, was, c.Policy)
}

func (d *delivery) managerChange(ctx context.Context, a bundle.Access, was, next policy) int {
	allowed := was
	allowed.Enabled = was.Enabled && next.Enabled
	allowed.Documents, allowed.Assets, allowed.Fields = next.Documents, next.Assets, next.Fields
	if !samePolicy(allowed, next) {
		return 403
	}
	// Other fields show more of every document, so all of them count.
	fields := !samePolicy(policy{Fields: was.Fields}, policy{Fields: next.Fields})
	for _, id := range next.Documents {
		if !fields && slices.Contains(was.Documents, id) {
			continue
		}
		doc, err := d.host.GetDocument(ctx, a, id)
		if status := viewed(doc != nil, err); status != 200 {
			return status
		}
	}
	for _, id := range next.Assets {
		if slices.Contains(was.Assets, id) {
			continue
		}
		asset, err := d.host.GetAsset(ctx, a, id)
		if status := viewed(asset != nil, err); status != 200 {
			return status
		}
	}
	return 200
}

func viewed(found bool, err error) int {
	switch {
	case err == nil && found:
		return 200
	case err == nil, errors.Is(err, bundle.ErrNotFound), errors.Is(err, bundle.ErrForbidden):
		return 403
	}
	return 503
}

// samePolicy compares the stored form. A missing list equals an empty one.
func samePolicy(a, b policy) bool {
	stored := func(p policy) data {
		var out data
		raw, err := json.Marshal(p)
		if err != nil || json.Unmarshal(raw, &out) != nil {
			return nil
		}
		for name, value := range out {
			if v := reflect.ValueOf(value); !v.IsValid() || (v.Kind() == reflect.Slice || v.Kind() == reflect.Map) && v.Len() == 0 {
				delete(out, name)
			}
		}
		return out
	}
	first, second := stored(a), stored(b)
	return first != nil && second != nil && reflect.DeepEqual(first, second)
}
