package headless

import (
	"github.com/TonkaGo/TonkaGoCore/bundle"
	"testing"
)

func TestNestedProjection(t *testing.T) {
	p := policy{Relations: []string{"links"}, Read: []string{"title"}, Class: "article", Folder: "/news"}
	calls := 0
	lookup := func(id int64) (*bundle.Object, error) {
		calls++
		o := &bundle.Object{ID: id, ClassKey: p.Class, Path: "/news/item", Published: id != 3, Data: data{"links": []int{1, 2, 3, 4, 5, 6}, "secret": "hidden", "title": "ok"}}
		if id == 4 {
			o.Path = "/elsewhere/item"
		}
		if id == 5 {
			o.ClassKey = "other"
		}
		return o, nil
	}
	root, _ := lookup(1)
	render := renderer(p, lookup)
	rows := render(*root)["relations"].(data)["links"].([]data)
	if len(rows) != 2 || len(rows[0]["data"].(data)) != 1 || len(rows[0]["relations"].(data)["links"].([]data)) != 1 {
		t.Fatal("invalid projection")
	}
	for range 50 {
		render(*root)
	}
	if calls != 41 {
		t.Fatal(calls)
	}
}
