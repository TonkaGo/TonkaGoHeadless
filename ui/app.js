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
    "files",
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
    if (create && state.admin) n.add(new Option(t("New application"), ""));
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
        for (const k of ["create", "email", "upload", "create+email"])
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
    // Without administrator rights only content selection can change.
    const manager = !state.admin;
    const inline = input(c, "Inline drafts", p.InlineDrafts, "checkbox");
    const enabled = input(c, "Enabled", p.Enabled, "checkbox");
    const cache = input(c, "Private revalidation", p.Revalidate, "checkbox");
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
      ["Origins", "HTTPS origins", "list"],
      ["VisualOrigin", "Preview origin (HTTPS)"],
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
      ["Files", "Private file IDs", "ids"],
      ["Read", "Read fields", "list"],
      ["Relations", "Relations", "list"],
      ["Write", "Write fields", "list"],
    ]);
    group(card("Email", "mail"), [
      ["Email", "Email document ID", "number"],
      ["Variables", "Variables", "list"],
    ]);
    values.Actions = pairs(card("Actions", "api"), p.Actions, true);
    if (manager) {
      el(
        c,
        "p",
        "hint",
        t(
          "You can choose documents, assets and fields, disable the application and revoke keys. Administrators manage everything else.",
        ),
      );
      const open = [
        docs,
        ...Array.from(media.querySelectorAll("input")).slice(0, 1),
      ];
      if (p.Enabled) open.push(enabled);
      for (const n of content.querySelectorAll("input,select,button"))
        if (n !== c.querySelector("select") && !open.some((o) => o.contains(n)))
          n.disabled = true;
    }
    action(
      el(content, "div", "plugin-actions"),
      "Save",
      async () => {
        const Policy = {
          Enabled: enabled.checked,
          Revalidate: cache.checked,
          InlineDrafts: inline.checked,
          Scopes: allowed(),
        };
        for (const [key, read] of Object.entries(values)) Policy[key] = read();
        const change = manager
          ? {
              ...p,
              Enabled: Policy.Enabled,
              Documents: Policy.Documents,
              Assets: Policy.Assets,
              Fields: Policy.Fields,
            }
          : Policy;
        await request({
          Action: "save",
          App: name.value,
          Revision: item?.revision || 0,
          Policy: change,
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
      if (!state.admin) return;
      const link = el(c, "a", "", t("New application"));
      link.href = base;
      return;
    }
    if (state.admin) {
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
        network = input(limits, "IP addresses or networks (optional)");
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
    }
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
      for (const col of [
        "Name",
        "Permissions",
        "Limits",
        "Expires",
        "Last used",
        "",
      ])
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
          k.per_minute +
            " / min" +
            (k.client_network ? " · " + k.client_network : ""),
          new Date(k.expires).toLocaleString(document.documentElement.lang),
          k.used
            ? new Date(k.used).toLocaleString(document.documentElement.lang)
            : "—",
        ])
          el(row, "td", "", value);
        const td = el(row, "td");
        if (k.revoked) {
          td.textContent = t("Revoked");
          continue;
        }
        if (state.admin) action(td, "Edit limits", () => editLimits(k));
        action(td, "Revoke", async () => {
          if (await confirmKey()) {
            await request({ Action: "revoke", App: app, ID: k.id });
            location.reload();
          }
        });
      }
    }
    function editLimits(k) {
      const dialog = el(document.body, "dialog", "draft-dialog");
      dialog.onclose = () => dialog.remove();
      const form = el(dialog, "div", "plugin-stack");
      el(form, "h2", "", k.label);
      const quota = input(
          form,
          "Requests per minute",
          k.per_minute,
          "number",
        ),
        network = input(
          form,
          "IP addresses or networks (optional)",
          k.client_network,
        );
      const problem = el(form, "p", "hint");
      const footer = el(form, "div", "plugin-actions");
      action(footer, "Close", () => dialog.close());
      action(
        footer,
        "Save",
        async () => {
          try {
            await request({
              Action: "limit",
              App: app,
              ID: k.id,
              Network: network.value.trim(),
              PerMinute: Number(quota.value),
            });
          } catch {
            problem.textContent = t("Check your settings and reload.");
            return;
          }
          state = await request();
          dialog.close();
          table();
          message("Saved");
        },
        true,
      );
      dialog.showModal();
    }
    table();
  }
  function logs() {
    const c = card("Request log", "history");
    const table = el(el(c, "div", "data-grid-wrap"), "table", "data-grid");
    table.dataset.studioGrid = "";
    const head = el(el(table, "thead"), "tr"),
      body = el(table, "tbody");
    for (const col of ["UTC", "API", "API key", "HTTP", "ms"])
      el(head, "th", "", t(col));
    for (const log of state.logs) {
      const row = el(body, "tr");
      for (const text of [
        log.Time.slice(0, 19),
        log.Route,
        log.Key ? log.App + " · " + log.Label + " #" + log.Key : "—",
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
  async function editDraft(id, policy) {
    const snapshot = state.apps.find((item) => item.policy === policy);
    async function active() {
      const current = (await request()).apps?.find(
        (item) => item.name === snapshot.name,
      );
      return (
        current?.revision === snapshot.revision &&
        current.policy.Enabled &&
        current.policy.InlineDrafts &&
        current.policy.Scopes?.includes("preview") &&
        current.policy.Documents?.includes(id)
      );
    }
    if (!(await active())) throw Error();
    const url = "/admin/api/v1/documents/" + id;
    const res = await fetch(url + "?editables=working", { cache: "no-store" });
    if (!res.ok) throw Error();
    const doc = await res.json();
    if (
      !Number.isSafeInteger(doc.base_version) ||
      !Array.isArray(doc.editables)
    )
      throw Error();
    const dialog = el(document.body, "dialog", "draft-dialog");
    dialog.onclose = () => dialog.remove();
    el(dialog, "h2", "", doc.path || "#" + id);
    const body = el(dialog, "article", "draft-body");
    const controls = new Map();
    function fields(title, data, keys, name = title, brick = "") {
      for (const key of keys || []) {
        if (!Object.hasOwn(data || {}, key) || typeof data[key] !== "string")
          continue;
        const label = el(body, "div", "studio-field");
        el(label, "small", "", title + " · " + key);
        const preview = el(label, "button", "draft-preview", data[key] || key);
        preview.type = "button";
        const text = el(label, "textarea", "draft-text");
        text.setAttribute("aria-label", title + " · " + key);
        text.hidden = true;
        preview.onclick = () => {
          text.hidden = !text.hidden;
          if (!text.hidden) text.focus();
        };
        text.rows = key === "headline" ? 2 : 4;
        text.value = data[key];
        controls.set(JSON.stringify([name, brick, key]), text);
        text.oninput = () => {
          data[key] = text.value;
          preview.textContent = text.value || key;
        };
      }
    }
    for (const row of doc.editables) {
      if (["input", "textarea"].includes(row.type))
        fields(
          row.name,
          row.data,
          policy.Fields?.[row.name]?.filter((k) => k === "text"),
        );
      if (row.type === "block" && row.name.startsWith("areas:"))
        for (const brick of row.data?.bricks || [])
          fields(
            brick.type,
            brick.data,
            policy.Fields?.["brick:" + brick.type],
            row.name,
            brick.id,
          );
    }
    const footer = el(dialog, "div", "plugin-actions");
    action(footer, "Close", () => dialog.close());
    if (body.childElementCount)
      action(
        footer,
        "Save draft",
        async () => {
          if (!(await active())) {
            el(dialog, "p", "", t("Check your settings and reload."));
            return;
          }
          const response = await fetch(url + "/save", {
            method: "POST",
            headers: {
              "X-CSRF-Token": csrf,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              base_version: doc.base_version,
              editables: doc.editables.map(({ name, type, data }) => ({
                name,
                type,
                data,
              })),
            }),
          });
          if (!response.ok) {
            el(
              dialog,
              "p",
              "",
              t(
                response.status === 409
                  ? "Newer draft. Copy your edits before reloading."
                  : "Check your settings and reload.",
              ),
            );
            return;
          }
          dialog.close();
          message("Saved");
        },
        true,
      );
    else el(body, "p", "", t("No editable text"));
    // The editor initiates the connection to one dedicated frontend origin.
    // The child may propose text changes. Only the Studio user can save.
    if (policy.VisualOrigin && policy.Enabled && controls.size) {
      const target = new URL(policy.VisualOrigin);
      if (
        target.protocol !== "https:" ||
        target.origin !== policy.VisualOrigin ||
        target.origin === location.origin
      )
        throw Error();
      action(footer, "Visual preview", () => {
        if (dialog.querySelector("iframe")) return;
        const frame = el(dialog, "iframe", "draft-frame");
        frame.title = t("Visual preview");
        frame.referrerPolicy = "no-referrer";
        frame.sandbox = "allow-scripts allow-same-origin";
        dialog.classList.add("is-visual");
        const status = el(dialog, "p", "hint", t("Waiting for frontend"));
        let pending,
          connected = false,
          busy = false;
        function disconnect() {
          clearTimeout(pending);
          window.removeEventListener("message", receive);
          body.removeEventListener("input", queue);
          frame.remove();
          dialog.classList.remove("is-visual");
          status.hidden = false;
          status.textContent = t("Check your settings and reload.");
        }
        function queue() {
          clearTimeout(pending);
          pending = setTimeout(update, 180);
        }
        async function update() {
          if (busy) {
            queue();
            return;
          }
          busy = true;
          try {
            if (!(await active())) {
              disconnect();
              return;
            }
          } catch {
            disconnect();
            return;
          } finally {
            busy = false;
          }
          if (!dialog.open || !frame.isConnected) return;
          connected = true;
          status.hidden = true;
          frame.contentWindow?.postMessage(
            {
              type: "tonkago.fields",
              id,
              values: Array.from(controls, ([field, input]) => [
                field,
                input.value,
              ]),
            },
            target.origin,
          );
        }
        function receive(event) {
          if (
            event.source !== frame.contentWindow ||
            event.origin !== target.origin ||
            event.data?.id !== id
          )
            return;
          if (event.data.type === "tonkago.ready") {
            queue();
            return;
          }
          const { field, text } = event.data;
          const input = controls.get(field);
          if (
            !connected ||
            event.data.type !== "tonkago.edit" ||
            !input ||
            typeof text !== "string" ||
            text.length > 65536
          )
            return;
          input.value = text;
          input.dispatchEvent(new Event("input"));
          input.hidden = false;
        }
        window.addEventListener("message", receive);
        body.addEventListener("input", queue);
        dialog.addEventListener("close", disconnect, { once: true });
        // Keep the origin fixed even for document paths beginning with //.
        target.pathname = doc.path || "/";
        frame.src = target.href;
      });
    }
    dialog.showModal();
  }
  function overview(current) {
    const section = card("API map", "account_tree");
    const toolbar = el(section, "div", "plugin-inline map-toolbar");
    const app = choose(toolbar, current, false);
    function link(target, title) {
      const a = el(toolbar, "a", "", t(title));
      a.href = base + target + (app ? "?app=" + encodeURIComponent(app) : "");
    }
    if (!app) {
      link("", "New application");
      return;
    }
    const policy = state.apps.find((a) => a.name === app).policy;
    const keys = (state.keys ?? []).filter((k) => k.app === app);
    const names = (s) => t(s[0].toUpperCase() + s.slice(1));
    const label = el(
      toolbar,
      "strong",
      "",
      policy.Site + " / " + policy.Language,
    );
    if (!policy.Enabled) label.textContent += " · " + t("Disabled");
    link("", "Applications");
    link("/keys", "API keys");
    el(
      section,
      "p",
      "hint",
      t(
        "Select a key and permission. The server also checks user rights, network, limits and content availability.",
      ),
    );
    const graph = el(section, "div", "api-map");
    const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    lines.setAttribute("aria-hidden", "true");
    graph.append(lines);
    function column(title) {
      const list = el(graph, "div", "map-col");
      el(list, "h3", "", t(title));
      return list;
    }
    const left = column("API keys"),
      middle = column("Permissions"),
      right = column("Endpoints");
    const keyList = el(left, "div", "map-key-list");
    const summary = el(right, "div", "map-summary");
    summary.setAttribute("aria-live", "polite");
    const paths = el(right, "div", "map-paths");
    const keyButtons = new Map(),
      scopeButtons = new Map();
    const clock = Date.now() - Date.parse(state.asOf);
    function reason(k) {
      if (k.revoked) return "Revoked";
      if (Date.parse(k.expires) <= Date.now() - clock) return "Expired";
      if (!policy.Enabled) return "Disabled";
      return "";
    }
    function granted(k, s) {
      return (
        k && !reason(k) && k.scopes.includes(s) && policy.Scopes?.includes(s)
      );
    }
    const configured = {
      documents: policy.Documents?.length,
      preview: policy.Documents?.length,
      files: policy.Files?.length,
      assets: policy.Assets?.length,
      objects: policy.Class && policy.Parent && policy.Folder,
      create:
        policy.Class && policy.Parent && policy.Folder && policy.Write?.length,
      update:
        policy.Class && policy.Parent && policy.Folder && policy.Write?.length,
      upload: policy.UploadFolder && policy.UploadFolder !== "/",
      email: policy.Email,
      schema: true,
    };
    const targets = {
      documents: (policy.Documents || []).map((id) => "#" + id).join(", "),
      preview: (policy.Documents || []).map((id) => "#" + id).join(", "),
      files: (policy.Files || []).join(", "),
      assets: (policy.Assets || []).map((id) => "#" + id).join(", "),
      upload: policy.UploadFolder,
      objects: [policy.Class, policy.Folder, ...(policy.Read || [])].join(
        " · ",
      ),
      create: [policy.Class, policy.Folder, ...(policy.Write || [])].join(
        " · ",
      ),
      email: "#" + policy.Email,
      schema: "/schema",
    };
    targets.update = targets.create;
    let key =
      keys.find((k) => granted(k, "documents")) ??
      keys.find((k) => !reason(k)) ??
      keys[0];
    let scope = "documents";
    function pick(k) {
      key = k;
      if (!granted(k, scope))
        scope =
          scopes.find((s) => granted(k, s)) ?? k?.scopes?.[0] ?? "documents";
      draw();
    }
    if (!keys.length) el(keyList, "p", "hint", t("No API keys"));
    for (const k of keys) {
      const b = el(keyList, "button", "map-key");
      b.type = "button";
      el(b, "strong", "", k.label);
      el(
        b,
        "small",
        "",
        "#" +
          k.id +
          " · " +
          k.per_minute +
          " / min" +
          (k.client_network ? " · " + k.client_network : ""),
      );
      b.onclick = () => pick(k);
      keyButtons.set(k, b);
    }
    for (const s of scopes) {
      const b = el(middle, "button", "map-scope");
      b.type = "button";
      b.dataset.scope = s;
      el(b, "span", "material-symbol");
      el(b, "span", "", names(s));
      b.onclick = () => {
        scope = s;
        draw();
      };
      scopeButtons.set(s, b);
    }
    function connect(from, to, active) {
      const root = graph.getBoundingClientRect(),
        a = from.getBoundingClientRect(),
        b = to.getBoundingClientRect();
      const x = a.right - root.left,
        y = a.top + a.height / 2 - root.top,
        end = b.left - root.left,
        h = b.top + b.height / 2 - root.top;
      if (end <= x) return;
      const path = document.createElementNS(lines.namespaceURI, "path");
      const mid = (x + end) / 2;
      path.setAttribute("d", `M${x},${y} C${mid},${y} ${mid},${h} ${end},${h}`);
      if (active) path.classList.add("map-active");
      lines.append(path);
    }
    function curves() {
      lines.replaceChildren();
      const from = keyButtons.get(key);
      if (!from) return;
      const bounds = keyList.getBoundingClientRect(),
        rect = from.getBoundingClientRect();
      if (rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1) {
        for (const [s, b] of scopeButtons)
          if (granted(key, s)) connect(from, b, s === scope);
      }
      if (granted(key, scope) && configured[scope])
        connect(scopeButtons.get(scope), summary, true);
    }
    function draw() {
      for (const [k, b] of keyButtons) {
        b.setAttribute("aria-pressed", String(k === key));
        b.classList.toggle("map-blocked", !!reason(k));
        b.firstChild.textContent =
          k.label + (reason(k) ? " · " + t(reason(k)) : "");
      }
      for (const [s, b] of scopeButtons) {
        b.setAttribute("aria-pressed", String(scope === s));
        const allowed = granted(key, s);
        b.dataset.access = allowed
          ? configured[s]
            ? "granted"
            : "incomplete"
          : "blocked";
        b.firstChild.textContent = allowed
          ? configured[s]
            ? "check_circle"
            : "warning"
          : "lock";
        b.setAttribute(
          "aria-label",
          names(s) +
            " · " +
            t(
              allowed
                ? configured[s]
                  ? "Configured"
                  : "Incomplete"
                : "Blocked",
            ),
        );
      }
      paths.replaceChildren();
      summary.replaceChildren();
      const why = !key
        ? "No API keys"
        : reason(key) ||
          (!policy.Scopes?.includes(scope)
            ? "Disabled for application"
            : !key.scopes.includes(scope)
              ? "Not granted to key"
              : !configured[scope]
                ? "Incomplete"
                : "Configured");
      summary.dataset.access = why === "Configured" ? "granted" : "blocked";
      el(summary, "strong", "", names(scope) + " · " + t(why));
      if (configured[scope]) el(summary, "small", "", targets[scope]);
      if (scope === "preview" || scope === "documents") {
        for (const id of policy.Documents || []) {
          if (!Number.isSafeInteger(id) || id < 1) continue;
          const row = el(paths, "div", "plugin-inline");
          if (
            policy.Enabled &&
            policy.InlineDrafts &&
            policy.Scopes?.includes("preview")
          )
            action(row, "Inline drafts", () => editDraft(id, policy));
          for (const [label, suffix] of [
            ["Edit", ""],
            ["Preview", "/preview"],
          ]) {
            const link = el(row, "a", "", t(label) + " #" + id);
            link.href = "/admin/documents/" + id + suffix;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
          }
        }
      }
      el(paths, "code", "map-base", api);
      function route(method, path) {
        const row = el(paths, "div", "map-endpoint");
        el(row, "b", "", method);
        el(row, "code", "", path);
      }
      for (const op of state.routes)
        if (op.scope === scope) route(op.method, op.path);
      for (const [alias, s] of Object.entries(policy.Actions ?? {}))
        if (s.split("+").includes(scope)) {
          route("POST", "actions/" + alias);
          if (s.includes("+"))
            el(
              paths,
              "small",
              "",
              t("Create+email") +
                " · " +
                t(
                  s
                    .split("+")
                    .every((step) => granted(key, step) && configured[step])
                    ? "Configured"
                    : "Blocked",
                ),
            );
        }
      curves();
    }
    pick(key);
    new ResizeObserver(curves).observe(graph);
    keyList.addEventListener("scroll", curves, { passive: true });
    const timer = setInterval(() => {
      if (!document.hidden) draw();
    }, 30000);
    addEventListener("pagehide", () => clearInterval(timer), { once: true });
  }
  async function start() {
    const nav = document.querySelector("nav");
    let render = apps;
    for (const [suffix, title, icon, fn] of [
      ["/map", "API map", "account_tree", overview],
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
