package headless

import (
	"encoding/json"
	"path"
	"strconv"

	"github.com/TonkaGo/TonkaGoCore/bundle"
)

// The lookup budget is shared by the whole page, including inaccessible targets.
func renderer(p policy, lookup func(int64) (*bundle.Object, error)) func(bundle.Object) data {
	remaining := 40
	seen := map[int64]bool{}
	var visit func(bundle.Object, int) data
	visit = func(o bundle.Object, depth int) data {
		out := data{"id": o.ID, "class": o.ClassKey, "data": project(o.Data, p.Read)}
		if depth == 2 || remaining == 0 || len(p.Relations) == 0 {
			return out
		}
		seen[o.ID] = true
		defer delete(seen, o.ID)
		links := data{}
		for _, field := range p.Relations {
			raw, err := json.Marshal(o.Data[field])
			if err != nil || len(raw) > 8192 {
				continue
			}
			var values []json.RawMessage
			if json.Unmarshal(raw, &values) != nil {
				values = []json.RawMessage{raw}
			}
			children := []data{}
			for _, v := range values {
				if remaining == 0 {
					break
				}
				id, err := strconv.ParseInt(string(v), 10, 64)
				if err != nil || id <= 0 || seen[id] {
					continue
				}
				remaining--
				child, err := lookup(id)
				if err != nil || child == nil || child.ID != id || !child.Published || child.ClassKey != p.Class || path.Dir(child.Path) != p.Folder {
					continue
				}
				children = append(children, visit(*child, depth+1))
			}
			links[field] = children
		}
		out["relations"] = links
		return out
	}
	return func(o bundle.Object) data { return visit(o, 0) }
}
