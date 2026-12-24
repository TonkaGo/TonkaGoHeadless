(() => {
  "use strict";
  const base = "/admin/plugins/headless",
    api = "/b/headless/v1/api/";
  const labels =
    JSON.parse(document.querySelector("#labels").textContent) || {};
  const t = (s) => labels[s] || s;
  const content = document.querySelector("#content"),
    notice = document.querySelector("#notice");
  const scopes = [
    "documents",
    "preview",
    "assets",
    "upload",
    "objects",
    "create",
    "update",
    "email",
    "schema",
  ];
  let csrf = "",
    state = {};
  function el(parent, tag, cls = "", text = "") {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function message(s, error = false) {
    notice.hidden = false;
    notice.className = "plugin-notice " + (error ? "is-error" : "is-info");
    notice.textContent = t(s);
  }
  function fail() {
    message("Check your settings and reload.", true);
  }
  function action(parent, label, fn, primary = false) {
    const b = el(parent, "button", primary ? "primary" : "", t(label));
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch {
        fail();
      } finally {
        b.disabled = false;
      }
    };
  }
  function card(title, icon) {
    const c = el(content, "section", "studio-card"),
      h = el(c, "header");
    el(h, "span", "material-symbol", icon);
    el(h, "h2", "", t(title));
    return c;
  }
  function input(parent, title, value = "", type = "text") {
    const label = el(
      parent,
      "label",
      type === "checkbox" ? "checkbox" : "studio-field",
    );
    if (type !== "checkbox") el(label, "span", "", t(title));
    const n = el(label, type === "select" ? "select" : "input");
    if (type !== "select") n.type = type;
    else if (title !== "Actions") n.dataset.studioFilter = t(title);
    if (type === "checkbox") {
      n.checked = !!value;
      label.append(" " + t(title));
    } else n.value = value ?? "";
    n.setAttribute("aria-label", t(title));
    n.autocomplete = "off";
    return n;
  }
  function permissions(c, allowed, selected = []) {
    const line = el(c, "div", "plugin-inline");
    const boxes = allowed.map((s) => [
      s,
      input(
        line,
        s[0].toUpperCase() + s.slice(1),
        selected?.includes(s),
        "checkbox",
      ),
    ]);
    return () => boxes.filter(([, n]) => n.checked).map(([s]) => s);
  }
  async function request(body) {
    const res = await fetch(
      base + "/api",
      body
        ? {
            method: "POST",
            headers: {
              "X-CSRF-Token": csrf,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
          }
        : {},
    );
    if (!res.ok) throw Error();
    return res.json();
  }
  function choose(c, current, create, change) {
    const n = input(c, "Applications", "", "select");
    if (create) n.add(new Option(t("New application"), ""));
    for (const a of state.apps || []) n.add(new Option(a.name, a.name));
    if (current) n.value = current;
    n.onchange = () => {
      const url = new URL(location.href);
      url.searchParams.set("app", n.value);
      location.assign(url);
    };
    return n.value;
  }
  function pairs(c, initial, actions = false) {
    const grid = el(el(c, "div", "data-grid-wrap"), "table", "data-grid");
    const head = el(el(grid, "thead"), "tr"),
      body = el(grid, "tbody");
    const title = actions ? "Endpoint" : "Editable or brick",
      value = actions ? "Actions" : "Read fields";
    for (const col of [title, value, ""]) el(head, "th", "", t(col));
    function add(key = "", list = "") {
      const row = el(body, "tr");
      const name = input(el(row, "td"), title, key);
      name.placeholder = actions ? "contact" : "brick:hero";
      const field = input(
        el(row, "td"),
        value,
        list,
        actions ? "select" : "text",
      );
      if (actions) {
        for (const k of ["create", "email", "upload"])
          field.add(new Option(t(k[0].toUpperCase() + k.slice(1)), k));
        field.value = list || "create";
      } else field.placeholder = "headline, text";
      action(el(row, "td"), "Remove", () => row.remove());
    }
    for (const [k, v] of Object.entries(initial || {})) add(k, v);
    action(
      el(c, "div", "plugin-actions"),
      actions ? "Add endpoint" : "Add field",
      () => add(),
    );
    return () => {
      const result = Object.create(null);
      for (const row of body.rows) {
        const [key, field] = row.querySelectorAll("input,select");
        const name = key.value.trim();
        if (!name || Object.hasOwn(result, name)) throw Error();
        result[name] = actions
          ? field.value
          : field.value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
      }
      return result;
    };
  }
  function apps(current) {
    content.replaceChildren();
    const c = card("Applications", "apps"),
      app = choose(c, current, true, apps);
    const item = state.apps?.find((a) => a.name === app),
      p = item?.policy || {};
    const name = input(c, "Name", app);
    name.disabled = !!app;
    const enabled = input(c, "Enabled", p.Enabled, "checkbox");
    const values = {};
    function group(parent, items) {
      const line = el(parent, "div", "plugin-inline");
      for (const [key, title, kind] of items) {
        const initial = p[key] ?? "";
        if (key === "Class") {
          const n = input(line, title, "", "select");
          n.add(new Option("—", ""));
          for (const c of state.classes || [])
            n.add(new Option(c.Name + " (" + c.Key + ")", c.Key));
          n.value = initial;
          values[key] = () => n.value;
          continue;
        }
        const n = input(
          line,
          title,
          initial,
          kind === "number" ? "number" : "text",
        );
        values[key] = () => {
          if (kind === "number") return Number(n.value);
          if (!kind) return n.value.trim();
          const list = n.value
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          return kind === "ids" ? list.map(Number) : list;
        };
      }
    }
    group(c, [
      ["Reader", "User ID", "number"],
      ["Site", "Site"],
      ["Language", "Language"],
    ]);
    const allowed = permissions(
      card("Permissions", "shield"),
      scopes,
      p.Scopes,
    );
    const docs = card("Documents", "article");
    el(docs, "p", "hint", t("Separate IDs and field names with commas."));
    group(docs, [["Documents", "Documents", "ids"]]);
    values.Fields = pairs(docs, p.Fields);
    const media = card("Assets", "image");
    el(media, "p", "hint", t("Upload only public images."));
    group(media, [
      ["Assets", "Assets", "ids"],
      ["UploadFolder", "Upload folder"],
    ]);
    const objects = card("Objects", "deployed_code");
    group(objects, [
      ["Class", "Class"],
      ["Parent", "Folder ID", "number"],
      ["Folder", "Folder path"],
    ]);
    group(objects, [
      ["Read", "Read fields", "list"],
      ["Write", "Write fields", "list"],
    ]);
    group(card("Email", "mail"), [
      ["Email", "Email document ID", "number"],
      ["Variables", "Variables", "list"],
    ]);
    values.Actions = pairs(card("Actions", "api"), p.Actions, true);
    action(
      el(content, "div", "plugin-actions"),
      "Save",
      async () => {
        const Policy = { Enabled: enabled.checked, Scopes: allowed() };
        for (const [key, read] of Object.entries(values)) Policy[key] = read();
        await request({
          Action: "save",
          App: name.value,
          Revision: item?.revision || 0,
          Policy,
        });
        location.assign(
          base + "?app=" + encodeURIComponent(name.value) + "&saved=1",
        );
      },
      true,
    );
  }
  function confirmKey() {
    return new Promise((resolve) => {
      const nonce = crypto.randomUUID();
      function receive(event) {
        if (
          event.source !== parent ||
          event.origin !== location.origin ||
          event.data?.reply !== nonce ||
          event.data["tonkago-bridge"] !== true
        )
          return;
        window.removeEventListener("message", receive);
        resolve(event.data.ok && event.data.payload === true);
      }
      window.addEventListener("message", receive);
      parent.postMessage(
        {
          "tonkago-bridge": true,
          version: 1,
          nonce,
          action: "confirm",
          payload: {
            title: t("Revoke"),
            message: t("Revoke this key?"),
            confirm_label: t("Revoke"),
          },
        },
        location.origin,
      );
      setTimeout(() => {
        window.removeEventListener("message", receive);
        resolve(false);
      }, 60000);
    });
  }
  function keys(current) {
    content.replaceChildren();
    const c = card("API keys", "key"),
      app = choose(c, current, false, keys);
    if (!app) {
      const link = el(c, "a", "", t("New application"));
      link.href = base;
      return;
    }
    const line = el(c, "div", "plugin-inline"),
      label = input(line, "Name"),
      days = input(line, "Days", 30, "number");
    el(
      c,
      "p",
      "hint",
      t("Preview keys are separate and expire after 15 minutes."),
    );
    const limits = el(c, "div", "plugin-inline"),
      quota = input(limits, "Requests per minute", 120, "number"),
      network = input(limits, "IP network (optional)");
    const allowed = permissions(
      c,
      state.apps.find((a) => a.name === app).policy.Scopes || [],
    );
    action(
      el(c, "div", "plugin-actions"),
      "Create",
      async () => {
        const { key } = await request({
          Action: "issue",
          App: app,
          Label: label.value,
          Days: Number(days.value),
          Network: network.value.trim(),
          PerMinute: Number(quota.value),
          Scopes: allowed(),
        });
        const secret = input(c, "Copy now. This key appears only once.", key);
        secret.readOnly = true;
        secret.select();
        state = await request();
        table();
      },
      true,
    );
    const search = input(c, "Search", "", "search");
    search.dataset.studioSearch = t("Clear search");
    search.oninput = () => table();
    const wrap = el(c, "div", "data-grid-wrap");
    wrap.dataset.studioList = "";
    function table() {
      wrap.replaceChildren();
      const grid = el(wrap, "table", "data-grid"),
        head = el(el(grid, "thead"), "tr"),
        body = el(grid, "tbody");
      for (const col of ["Name", "Permissions", "Expires", "Last used", ""])
        el(head, "th", "", t(col));
      for (const k of state.keys || []) {
        if (
          k.app !== app ||
          !k.label.toLowerCase().includes(search.value.toLowerCase())
        )
          continue;
        const row = el(body, "tr");
        for (const value of [
          k.label,
          k.scopes.map((s) => t(s[0].toUpperCase() + s.slice(1))).join(", "),
          new Date(k.expires).toLocaleString(document.documentElement.lang),
          k.used
            ? new Date(k.used).toLocaleString(document.documentElement.lang)
            : "—",
        ])
          el(row, "td", "", value);
        const td = el(row, "td");
        if (k.revoked) td.textContent = t("Revoked");
        else
          action(td, "Revoke", async () => {
            if (await confirmKey()) {
              await request({ Action: "revoke", App: app, ID: k.id });
              location.reload();
            }
          });
      }
    }
    table();
  }
  function logs() {
    const c = card("Request log", "history");
    const table = el(el(c, "div", "data-grid-wrap"), "table", "data-grid");
    table.dataset.studioGrid = "";
    const head = el(el(table, "thead"), "tr"),
      body = el(table, "tbody");
    for (const col of ["UTC", "API", "HTTP", "ms"]) el(head, "th", "", col);
    for (const log of state.logs) {
      const row = el(body, "tr");
      for (const text of [
        log.Time.slice(0, 19),
        log.Route,
        log.Status,
        log.Milliseconds,
      ])
        el(row, "td", "", text);
    }
  }
  function explorer() {
    const c = card("API explorer", "api"),
      route = input(c, "GET", "", "select");
    for (const path of [
      "schema",
      "documents",
      "assets",
      "objects",
      "sitemap",
      "navigation",
    ])
      route.add(new Option(api + path, path));
    const key = input(c, "API keys", "", "password"),
      out = el(c, "pre");
    action(
      el(c, "div", "plugin-actions"),
      "Run",
      async () => {
        const res = await fetch(api + route.value, {
          headers: { Authorization: "Bearer " + key.value },
          credentials: "omit",
          redirect: "error",
        });
        key.value = "";
        out.textContent =
          res.status + " " + JSON.stringify(await res.json(), null, 2);
      },
      true,
    );
  }
  async function start() {
    const nav = document.querySelector("nav");
    let render = apps;
    for (const [suffix, title, icon, fn] of [
      ["", "Applications", "apps", apps],
      ["/keys", "API keys", "key", keys],
      ["/explorer", "API explorer", "api", explorer],
      ["/logs", "Request log", "history", logs],
    ]) {
      const a = el(nav, "a", "document-subnav-item");
      a.href = base + suffix;
      a.setAttribute("aria-label", t(title));
      if (a.pathname === location.pathname) {
        render = fn;
        a.classList.add("document-subnav-item-active");
        a.setAttribute("aria-current", "page");
      }
      el(a, "span", "material-symbol", icon);
      el(a, "span", "document-subnav-label", t(title));
    }
    const me = await (await fetch("/admin/api/v1/auth/me")).json();
    csrf = me.csrf_token;
    state = await request();
    const q = new URLSearchParams(location.search);
    const selected = q.get("app");
    render(state.apps?.some((a) => a.name === selected) ? selected : undefined);
    if (q.has("saved")) message("Saved");
    await import("/admin/plugin-ui/controls-v1.js");
  }
  start().catch(fail);
})();
