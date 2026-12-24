import { readFileSync } from "node:fs";
import { visual } from "./visual.mjs";
import { chromium } from "playwright-core";
import { frontends } from "./frontends.mjs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const base = "http://" + process.env.TONKAGO_BIND_ADDR;
const browser = await chromium.launch({ headless: true });
// A role with headless.manage selects content, but never extends rights.
async function managers(browser, call, root, key, visible) {
  const api = "/admin/api/v1",
    admin = "/admin/plugins/headless";
  const role = await call(api + "/roles", {
    name: "Headless manager",
    permissions: ["headless.manage"],
    workspaces: [
      {
        element_type: "document",
        path_prefix: "/welcome",
        can_list: true,
        can_view: true,
      },
    ],
  });
  await call(api + "/users/3/roles/" + role.id, {});
  const page = await browser.newPage({ baseURL: base, colorScheme: "light" });
  page.setDefaultTimeout(5000);
  let csrf = "";
  const send = async (url, data) =>
    page.request.fetch(url, {
      method: data ? "POST" : "GET",
      data,
      headers: { "X-CSRF-Token": csrf },
    });
  const login = await send(api + "/auth/login", {
    username: "manager",
    password: process.env.TONKAGO_USER_PASSWORD,
  });
  assert.equal(login.status(), 200);
  csrf = (await (await send(api + "/auth/me")).json()).csrf_token;
  const state = await (await send(admin + "/api")).json();
  assert.equal(state.admin, false);
  assert.equal(state.classes, undefined);
  assert(state.logs.some((row) => row.Label === "Network" && row.Key > 0));
  const app = state.apps.find((item) => item.name === "Demo");
  const save = async (change, revision = app.revision) =>
    (
      await send(admin + "/api", {
        Action: "save",
        App: "Demo",
        Revision: revision,
        Policy: { ...app.policy, ...change },
      })
    ).status();
  assert.equal(await save({ Reader: 1 }), 403);
  assert.equal(await save({ Scopes: ["documents"] }), 403);
  assert.equal(await save({ Documents: [1, visible] }), 403);
  assert.equal(await save({}, app.revision + 1), 409);
  for (const Action of ["issue", "limit"]) {
    const res = await send(admin + "/api", {
      Action,
      App: "Demo",
      Label: "Own",
      ID: 1,
      PerMinute: 100,
      Scopes: ["schema"],
      Days: 1,
    });
    assert.equal(res.status(), 403);
  }
  await page.goto(admin + "/keys?app=Demo");
  await page.getByRole("button", { name: "Revoke" }).first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Create" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Edit limits" }).count(), 0);
  await page.goto(admin + "?app=Demo");
  await page.getByText("Administrators manage everything else.").waitFor();
  assert(await page.getByLabel("User ID").isDisabled());
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/saved=1/);
  const after = await (await send(admin + "/api")).json();
  const saved = after.apps.find((item) => item.name === "Demo");
  assert.equal(saved.revision, app.revision + 1);
  assert.equal(saved.policy.Reader, app.policy.Reader);
  assert.deepEqual(saved.policy.Scopes, app.policy.Scopes);
  const live = await page.request.get(root + "documents/" + visible, {
    headers: { Authorization: "Bearer " + key },
  });
  assert.equal(live.status(), 200);
  await page.close();
}
async function runChecks() {
  const page = await browser.newPage({ baseURL: base, colorScheme: "light" });
  page.setDefaultTimeout(5000);
  const api = "/admin/api/v1",
    admin = "/admin/plugins/headless",
    root = "/b/headless/v1/api/";
  const req = page.request;
  let csrf = "";
  async function call(url, data) {
    const res = await req.fetch(url, {
      method: data ? "POST" : "GET",
      data,
      headers: { "X-CSRF-Token": csrf },
    });
    if (!res.ok()) throw Error(url + " status " + res.status());
    return res.json();
  }
  await call(api + "/auth/login", {
    username: "admin",
    password: process.env.TONKAGO_USER_PASSWORD,
  });
  csrf = (await call(api + "/auth/me")).csrf_token;
  const role = await call(api + "/roles", {
    name: "Delivery",
    permissions: ["assets.upload"],
    workspaces: [
      ...["object", "asset"].map((element_type) => ({
        element_type,
        path_prefix: "/",
        can_list: true,
        can_view: true,
        can_create: true,
        can_save: true,
      })),
      {
        element_type: "document",
        path_prefix: "/",
        can_list: true,
        can_view: true,
        can_save: true,
        can_publish: true,
      },
    ],
  });
  await call(api + "/users/2/roles/" + role.id, {});
  const site = (await call(api + "/documents/sites"))[0];
  const doc = await call(api + "/documents", {
    site_id: 1,
    parent_id: 1,
    key: "welcome",
    type: "document",
    template: "site/documents/default.html",
    seo_title: "Welcome",
  });
  const article =
    process.env.HEADLESS_SPEED === "yes" &&
    process.env.HEADLESS_SPEED_PAGE === "article";
  const sections = article
    ? Array.from({ length: 40 }, (_, i) => ({
        id: "section-" + i,
        type: "text",
        data: {
          title: "Chapter " + (i + 1),
          text: Array.from(
            { length: 16 },
            (_, j) =>
              "Section " +
              i +
              " item " +
              j +
              ": Product dimensions, materials and instructions for use.",
          ).join(" "),
          link: "/catalog/" + i,
          internal: "omit",
        },
      }))
    : [];
  await call(api + "/documents/" + doc.id + "/publish", {
    editables: [
      { name: "headline", type: "input", data: { text: "Published" } },
      ...(article
        ? [{ name: "areas:main", type: "block", data: { bricks: sections } }]
        : []),
    ],
  });
  await call(api + "/documents/" + doc.id + "/save", {
    editables: [{ name: "headline", type: "input", data: { text: "Draft" } }],
  });
  console.log("Published fixture", site.key, doc.language);
  const nav = await page.goto(admin);
  assert.equal(nav.status(), 200);
  await page.locator(".studio-card").first().waitFor();
  console.log("Studio", await page.locator("h2").allTextContents());
  const cls = await call(api + "/classes", {
    name: "ExampleEntry",
    definition: {
      fields: [
        { name: "title", type: "input" },
        { name: "internal", type: "input" },
      ],
    },
  });
  const folder = await call(api + "/objects", {
    kind: "folder",
    key: "entries",
    parent_id: null,
  });
  const mail = await call(api + "/documents", {
    site_id: 1,
    parent_id: 1,
    key: "notification",
    type: "email",
  });
  const mailpath = api + "/documents/" + mail.id;
  assert.equal(
    (
      await req.put(mailpath + "/settings", {
        headers: { "X-CSRF-Token": csrf },
        data: {
          email_subject: "Delivery",
          email_from: "sender@example.test",
          email_to: "sink@example.test",
        },
      })
    ).status(),
    200,
  );
  await call(mailpath + "/publish", {
    editables: [
      { name: "body", type: "wysiwyg", data: { text: "<p>Contact</p>" } },
    ],
  });
  const policy = {
    InlineDrafts: true,
    VisualOrigin: "https://preview.example.test",
    Origins: ["https://reader.example.test"],
    Revalidate: true,
    Files: [7],
    Email: mail.id,
    Variables: ["name"],
    Actions: { contact: "create", notify: "create+email" },
    Enabled: true,
    Reader: 2,
    Site: site.key,
    Language: doc.language,
    Documents: [doc.id],
    Scopes: [
      "documents",
      "schema",
      "preview",
      "create",
      "update",
      "objects",
      "assets",
      "files",
      "upload",
      "email",
    ],
    Class: cls.key,
    Parent: folder.id,
    Folder: "/entries",
    Write: ["title"],
    Read: ["title"],
    UploadFolder: "/images",
    Fields: {
      headline: ["text"],
      ...(article ? { "brick:text": ["title", "text", "link"] } : {}),
    },
  };
  await call(admin + "/api", { Action: "save", App: "Demo", Policy: policy });
  await page.goto(admin + "?app=Demo");

  await page.locator(".studio-select").first().waitFor();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  assert.equal((await call(admin + "/api")).apps[0].revision, 2);
  await page.goto(admin + "?app=Demo");
  await page.locator(".studio-select").first().waitFor();
  if (process.env.CAPTURE === "yes")
    await page.screenshot({ path: "docs/images/applications.png" });
  await page.goto(admin + "/keys");
  await page.locator("input[type=text]").first().fill("Server");
  await page.locator("input[type=checkbox]").first().check();
  await page
    .getByLabel("Requests per minute")
    .fill(process.env.HEADLESS_SPEED === "yes" ? "16000" : "1000");
  await page.locator("button.primary").click();
  const key = await page.locator("input[readonly]").inputValue();
  if (process.env.HEADLESS_SPEED === "yes") {
    const { speed } = await import("./speed.mjs");
    await speed(
      base,
      doc.id,
      key,
      () => call(api + "/auth/me"),
      sections.length,
    );
    return;
  }
  const get = (path) =>
    req.get(root + path, { headers: { Authorization: "Bearer " + key } });
  assert.equal((await req.get(root + "documents")).status(), 401);
  assert.equal((await get("schema")).status(), 403);
  for (const path of ["documents", "sitemap", "navigation"]) {
    const rows = await (await get(path)).json();
    assert.deepEqual(
      rows.map((x) => x.id),
      [doc.id],
    );
  }
  const res = await get("documents/" + doc.id);
  assert.equal(res.status(), 200);
  for (const method of ["OPTIONS", "GET"])
    for (const origin of [
      "https://reader.example.test",
      "https://reader.example.test.invalid",
      "null",
    ]) {
      const ok = origin === "https://reader.example.test";
      const cors = await req.fetch(root + "documents", {
        method,
        headers: {
          Origin: origin,
          ...(method === "GET"
            ? { Authorization: "Bearer " + key }
            : { "Access-Control-Request-Method": "GET" }),
        },
      });
      assert.equal(
        cors.status(),
        ok ? (method === "GET" ? 200 : 204) : 403,
        method,
      );
      assert.equal(
        cors.headers()["access-control-allow-origin"],
        ok ? origin : undefined,
      );
      assert.equal(
        cors.headers()["access-control-allow-credentials"],
        undefined,
      );
    }
  await call(admin + "/api", {
    Action: "save",
    App: "Separate",
    Policy: { ...policy, Origins: ["https://other.example.test"] },
  });
  const secondKey = (
    await call(admin + "/api", {
      Action: "issue",
      App: "Separate",
      Label: "Other reader",
      Scopes: ["documents"],
      Days: 1,
    })
  ).key;
  const secondHeaders = { Authorization: "Bearer " + secondKey };
  const beforeRemoval = await req.get(root + "documents/" + doc.id, {
    headers: secondHeaders,
  });
  assert.equal(beforeRemoval.status(), 200);
  const oldTag = beforeRemoval.headers().etag;
  assert(oldTag);
  await call(admin + "/api", {
    Action: "save",
    App: "Separate",
    Revision: 1,
    Policy: {
      ...policy,
      Documents: [],
      Origins: ["https://other.example.test"],
    },
  });
  const removed = await req.get(root + "documents/" + doc.id, {
    headers: { ...secondHeaders, "If-None-Match": oldTag },
  });
  assert.equal(removed.status(), 404);
  assert.equal(removed.headers().etag, undefined);
  const foreign = await req.get(root + "documents", {
    headers: {
      Origin: "https://other.example.test",
      Authorization: "Bearer " + key,
    },
  });
  assert.equal(foreign.status(), 403);
  assert.equal(foreign.headers()["access-control-allow-origin"], undefined);
  const tag = res.headers().etag;
  assert(tag);
  assert.match(res.headers()["cache-control"], /private/);
  for (const [auth, status] of [
    [key, 304],
    ["", 401],
  ]) {
    const cached = await req.get(root + "documents/" + doc.id, {
      headers: { Authorization: "Bearer " + auth, "If-None-Match": tag },
    });
    assert.equal(cached.status(), status);
  }
  assert.equal((await res.json()).fields.headline.text, "Published");
  assert.equal(
    (await get("resolve?path=" + encodeURIComponent(doc.path))).status(),
    200,
  );
  assert.equal((await get("preview/" + doc.id)).status(), 403);
  const preview = (
    await call(admin + "/api", {
      Action: "issue",
      App: "Demo",
      Label: "Preview",
      Scopes: ["preview"],
      Days: 1,
    })
  ).key;
  const draft = await req.get(root + "preview/" + doc.id, {
    headers: { Authorization: "Bearer " + preview },
  });
  assert.equal(draft.status(), 200);
  assert.equal((await draft.json()).fields.headline.text, "Draft");
  assert.equal(draft.headers()["cache-control"], "no-store");
  const missingCSRF = await req.post(admin + "/api", {
    data: { Action: "issue", App: "Demo" },
  });
  assert.equal(missingCSRF.status(), 403);
  await frontends(browser, base + root, key, preview, doc.id);
  const write = (
    await call(admin + "/api", {
      Action: "issue",
      App: "Demo",
      Label: "Write",
      Scopes: [
        "files",
        "create",
        "update",
        "objects",
        "assets",
        "upload",
        "email",
      ],
      Days: 1,
    })
  ).key;
  const post = (route, data, method = "POST") =>
    req.fetch(root + route, {
      data,
      method,
      headers: { Authorization: "Bearer " + write },
    });
  assert.equal(
    (await post("objects", { data: { internal: "private" } })).status(),
    400,
  );
  assert.equal(
    (
      await post("actions/contact?dry_run=true", { data: { title: "Initial" } })
    ).status(),
    200,
  );
  assert.equal((await get("files/7")).status(), 403);
  assert.equal((await post("files/9", undefined, "GET")).status(), 404);
  const file = await post("files/7", undefined, "GET");
  assert.equal(await file.text(), "fixture");
  assert.equal(file.headers()["cache-control"], "no-store");
  assert.equal(file.headers()["content-disposition"], "attachment");
  const created = await post("objects", { data: { title: "Initial" } });
  assert.equal(created.status(), 201, "create");
  const entry = (await created.json()).id;
  assert.equal(
    (await post("objects/" + entry, undefined, "GET")).status(),
    404,
  );
  assert.equal(
    (
      await post("objects/" + entry, { data: { title: "Updated" } }, "PATCH")
    ).status(),
    200,
    "patch",
  );
  assert.equal((await post("assets", Buffer.from("invalid"))).status(), 415);
  const img = await page.screenshot({ type: "png" });
  const upload = await post("assets", img);
  assert.equal(upload.status(), 201);
  const asset = (await upload.json()).id;
  assert.equal((await post("assets/" + asset, undefined, "GET")).status(), 404);
  await call(admin + "/api", {
    Action: "save",
    App: "Demo",
    Revision: 2,
    Policy: { ...policy, Assets: [asset] },
  });
  assert.equal((await post("assets/" + asset, undefined, "GET")).status(), 200);
  assert.equal(
    (await (await post("assets", undefined, "GET")).json())[0].id,
    asset,
  );
  const objPath = api + "/objects/" + entry;
  const latest = await call(objPath);
  assert.equal(latest.working_data.title, "Updated");
  await call(objPath + "/publish", { base_version: latest.versions[0].number });
  const live = await (await post("objects/" + entry, undefined, "GET")).json();
  assert.deepEqual(live.data, { title: "Updated" });
  assert.equal(
    (await (await post("objects", undefined, "GET")).json())[0].id,
    entry,
  );
  assert.equal(
    (
      await post("objects/" + entry, { data: { title: "Draft" } }, "PATCH")
    ).status(),
    200,
  );
  assert.equal(
    (await (await post("objects/" + entry, undefined, "GET")).json()).data
      .title,
    "Updated",
  );
  assert.equal(
    (
      await post("emails", {
        variables: { name: "Test" },
        recipients: ["other@example.test"],
      })
    ).status(),
    400,
  );
  assert.equal(
    (await post("emails", { variables: { name: "Test" } })).status(),
    200,
    "send",
  );
  const payload = { data: { title: "Notify" }, variables: { name: "Example" } };
  const createOnly = (
    await call(admin + "/api", {
      Action: "issue",
      App: "Demo",
      Label: "Create only",
      Scopes: ["create"],
      Days: 1,
    })
  ).key;
  assert.equal(
    (
      await req.post(root + "actions/notify", {
        data: payload,
        headers: { Authorization: "Bearer " + createOnly },
      })
    ).status(),
    403,
  );
  assert.equal(
    (
      await post("actions/notify", { ...payload, variables: { name: "<tag>" } })
    ).status(),
    400,
  );
  assert.equal(
    (await post("actions/notify?dry_run=true", payload)).status(),
    200,
  );
  assert.equal(
    (
      await post("emails?dry_run=true", { variables: { name: "Example" } })
    ).status(),
    400,
  );
  const createdAndSent = await post("actions/notify", payload);
  assert.equal(createdAndSent.status(), 201);
  const outcome = await createdAndSent.json();
  assert(outcome.id && outcome.sent);
  const inbox = await (
    await fetch(process.env.MAILBOX + "/api/v1/messages")
  ).json();
  assert.equal(inbox.total, 2);
  console.log("Object, local mail and image checks OK");
  await page.goto(admin + "/keys");
  await page.locator(".studio-plugin-grid").first().waitFor();
  if (process.env.CAPTURE === "yes")
    await page.screenshot({ path: "docs/images/keys.png" });
  await page.goto(admin + "/map");
  await page.locator(".map-key").filter({ hasText: "Write" }).click();
  await page.locator("button[data-scope=create]").click();
  await page
    .locator(".map-endpoint")
    .filter({ hasText: "actions/contact" })
    .waitFor();
  if (process.env.CAPTURE_MAP === "yes")
    await page.screenshot({ path: "docs/images/map.png" });
  await page.locator("button[data-scope=documents]").click();
  await page.locator('a[href="/admin/documents/' + doc.id + '"]').waitFor();
  await page
    .locator('a[href="/admin/documents/' + doc.id + '/preview"]')
    .waitFor();
  await visual(page, base, doc, await res.json(), key);
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  const changed = await req.get(root + "preview/" + doc.id, {
    headers: { Authorization: "Bearer " + preview },
  });
  assert.equal((await changed.json()).fields.headline.text, "Edited draft");
  assert.equal(
    (await (await get("documents/" + doc.id)).json()).fields.headline.text,
    "Published",
  );
  await page.getByRole("button", { name: "Inline drafts" }).click();
  await page.getByRole("button", { name: "Edited draft", exact: true }).click();
  await page.locator(".draft-text").first().fill("Unsaved local edit");
  await call(api + "/documents/" + doc.id + "/save", {
    editables: [
      { name: "headline", type: "input", data: { text: "Newer draft" } },
    ],
  });
  const conflict = page.waitForResponse((r) =>
    r.url().endsWith("/documents/" + doc.id + "/save"),
  );
  await page.getByRole("button", { name: "Save draft" }).click();
  assert.equal((await conflict).status(), 409);
  assert.equal(
    await page.locator(".draft-text").first().inputValue(),
    "Unsaved local edit",
  );
  assert.equal(
    (
      await (
        await req.get(root + "preview/" + doc.id, {
          headers: { Authorization: "Bearer " + preview },
        })
      ).json()
    ).fields.headline.text,
    "Newer draft",
  );
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Inline drafts" }).click();
  await call(admin + "/api", {
    Action: "save",
    App: "Demo",
    Revision: 3,
    Policy: { ...policy, InlineDrafts: false, Assets: [asset] },
  });
  await page.route("https://preview.example.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body:
        '<script>parent.postMessage({type:"tonkago.ready",id:' +
        doc.id +
        '},"' +
        base +
        '")</script>',
    }),
  );
  await page.getByRole("button", { name: "Visual preview" }).click();
  await page
    .locator("dialog")
    .getByText("Check your settings and reload.")
    .waitFor();
  assert.equal(await page.locator(".draft-frame").count(), 0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.unrouteAll({ behavior: "wait" });
  const small = (
    await call(admin + "/api", {
      Action: "issue",
      App: "Demo",
      Label: "Small",
      PerMinute: 1,
      Scopes: ["schema"],
      Days: 1,
    })
  ).key;
  const schemaKey = (
    await call(admin + "/api", {
      Action: "issue",
      App: "Demo",
      Label: "Schema",
      Scopes: ["schema"],
      Days: 1,
    })
  ).key;
  const out = process.env.HEADLESS_TMP + "/types.ts";
  execFileSync("bun", ["packages/cli/src/index.ts", out], {
    env: {
      PATH: process.env.PATH,
      TONKAGO_API_URL: base + root,
      TONKAGO_API_KEY: schemaKey,
    },
  });
  const limited = () =>
    req.get(root + "schema", { headers: { Authorization: "Bearer " + small } });
  assert.equal((await limited()).status(), 200);
  assert.equal((await limited()).status(), 429);
  // The check host trusts 127.0.0.1 as its proxy.
  await call(admin + "/api", {
    Action: "issue",
    App: "Demo",
    Label: "Network",
    Network: "192.0.2.0/24, 198.51.100.7",
    Scopes: ["schema"],
    Days: 1,
  }).then(async ({ key: restricted }) => {
    const from = async (address) =>
      (
        await req.get(root + "schema", {
          headers: {
            Authorization: "Bearer " + restricted,
            ...(address && { "X-Forwarded-For": address }),
          },
        })
      ).status();
    assert.equal(await from("192.0.2.2"), 200);
    assert.equal(await from("198.51.100.7"), 200);
    assert.equal(await from("198.51.100.8"), 403);
    assert.equal(await from("192.0.2.2, 203.0.113.9"), 403);
    assert.equal(await from(""), 403);
    await page.goto(admin + "/keys?app=Demo");
    const row = page.locator("tr", { hasText: "Network" });
    await row.getByRole("button", { name: "Edit limits" }).click();
    const dialog = page.locator("dialog");
    await dialog
      .getByLabel("IP addresses or networks (optional)")
      .fill("203.0.113.9");
    await dialog.getByLabel("Requests per minute").fill("3");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    // Studio shows its own grid and hides the source table.
    await page
      .locator(".data-grid-value", { hasText: "3 / min · 203.0.113.9/32" })
      .waitFor();
    assert.equal(await from("192.0.2.2"), 403);
    // The two accepted requests above count in the same minute.
    assert.equal(await from("203.0.113.9"), 200);
    assert.equal(await from("203.0.113.9"), 429);
  });
  await managers(browser, call, root, key, doc.id);
  const info = await call(admin + "/api");
  assert(!JSON.stringify(info).includes(key));
  for (const path of ["/logs", "/explorer"]) {
    await page.goto(admin + path);
    await page
      .locator(path === "/logs" ? ".studio-plugin-grid" : ".studio-select")
      .first()
      .waitFor();
  }
  if (Number(process.env.SOAK_SECONDS) > 0) {
    const stop = performance.now() + 1000 * Number(process.env.SOAK_SECONDS);
    let cycles = 0;
    const counts = {};
    const samples = [];
    const rss = () =>
      Number(
        readFileSync(
          "/proc/" + process.env.HEADLESS_SERVER_PID + "/status",
          "utf8",
        ).match(/VmRSS:\s+(\d+)/)?.[1],
      );
    const startRSS = rss();
    while (performance.now() < stop) {
      const cycleStart = performance.now();
      const responses = await Promise.all(
        Array.from({ length: 8 }, () => get("documents/" + doc.id)),
      );
      for (const response of responses) {
        const code = response.status();
        assert([200, 429, 503].includes(code));
        counts[code] = (counts[code] || 0) + 1;
        await response.dispose();
      }
      await call(api + "/auth/me");
      samples.push(performance.now() - cycleStart);
      cycles++;
      if (cycles % 300 === 0)
        console.log(
          "Checkpoint",
          new Date().toISOString(),
          cycles,
          counts,
          rss(),
        );
      await page.waitForTimeout(1000);
    }
    samples.sort((a, b) => a - b);
    console.log(
      "Soak",
      cycles,
      counts,
      "batch+session p95 ms",
      samples[Math.floor(samples.length * 0.95)],
      "server KiB start/end",
      startRSS,
      rss(),
    );
    assert(
      counts[200] && (Number(process.env.SOAK_SECONDS) < 30 || counts[429]),
    );
    await page.waitForTimeout(61000);
    assert.equal((await get("documents/" + doc.id)).status(), 200);
  }
  const results = {};
  const began = performance.now();
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let i = 0; i < 30; i++) {
        if (i % 10 === 0)
          assert.equal((await req.get(api + "/auth/me")).status(), 200);
        const response = await get("documents/" + doc.id);
        results[response.status()] = (results[response.status()] || 0) + 1;
        await response.dispose();
      }
    }),
  );
  console.log(
    "360 requests",
    results,
    Math.round(performance.now() - began),
    "ms",
  );
  assert(results[200] && results[429]);
  assert(Object.keys(results).every((n) => ["200", "429", "503"].includes(n)));
  await new Promise((resolve) => setTimeout(resolve, 1200));
  assert.equal((await get("documents/" + doc.id)).status(), 200);
  await page.waitForTimeout(5500);
  const filtered = await call(api + "/error-log?origin=bundle:headless");
  assert(filtered.bundles.includes("headless") && filtered.errors.length);
  assert(filtered.errors.every((row) => row.details.bundle === "headless"));
  assert(
    (await call(api + "/error-log?origin=system")).errors.every(
      (row) => !row.details?.bundle,
    ),
  );
  assert(
    Array.isArray((await call(api + "/event-log?include_bundles=1")).bundles),
  );
  for (const [path, label] of [
    ["error-log", "All sources"],
    ["event-log", "All bundles"],
  ]) {
    await page.goto("/admin/" + path);
    await page.getByText(label, { exact: true }).first().click();
    if (path === "error-log")
      await page.getByRole("option", { name: /headless/ }).click();
    else await page.keyboard.press("Escape");
  }
  await call(admin + "/api", {
    Action: "revoke",
    App: "Demo",
    ID: info.keys.find((k) => k.label === "Server").id,
  });
  assert.equal((await get("documents/" + doc.id)).status(), 401);
  assert.equal(
    (
      await req.get(root + "documents/" + doc.id, {
        headers: { Authorization: "Bearer " + key, "If-None-Match": tag },
      })
    ).status(),
    401,
  );
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await call(admin + "/api", {
    Action: "save",
    App: "Demo",
    Revision: 5, // the manager saved once
    Policy: { ...policy, Enabled: false },
  });
  assert.equal((await post("objects", undefined, "GET")).status(), 403);
  console.log("Admin availability during load and application shutdown OK");
  console.log("Delivery, limits, recovery, revocation OK");
}
try {
  await runChecks();
} finally {
  await browser.close();
}
