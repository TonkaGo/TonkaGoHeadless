import { randomBytes, createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
export async function start(args, env, run) {
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const base = "http://127.0.0.1:" + port;
  const app = spawn(process.execPath, args, {
    env: {
      PATH: process.env.PATH,
      HOST: "127.0.0.1",
      PORT: String(port),
      NEXT_TELEMETRY_DISABLED: "1",
      ...env,
    },
    stdio: "ignore",
  });
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await fetch(base + "/favicon.ico");
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    await run(base);
  } finally {
    app.kill();
  }
}
export async function frontends(browser, url, key, preview, id) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  async function check(name, base) {
    const res = await page.goto(base);
    assert.equal(res.status(), 200, name);
    await page.getByText("Published", { exact: true }).first().waitFor();
    assert(!(await page.content()).includes(key));
    console.log(name, "rendered");
  }
  try {
    const secret = randomBytes(32).toString("hex");
    await start(
      [
        "node_modules/next/dist/bin/next",
        "start",
        "examples/next",
        "-H",
        "127.0.0.1",
      ],
      {
        TONKAGO_API_URL: url,
        TONKAGO_API_KEY: key,
        TONKAGO_PREVIEW_KEY: preview,
        TONKAGO_PREVIEW_ID: String(id),
        TONKAGO_PREVIEW_SECRET: secret,
        TONKAGO_WEBHOOK_SECRET: secret,
      },
      async (base) => {
        await check("Next", base);
        const stamp = String(Math.floor(Date.now() / 1000)),
          body = JSON.stringify({
            event: "document.publish",
            id: 4,
            document: id,
          });
        const sig = createHmac("sha256", secret)
          .update(stamp + "." + body)
          .digest("hex");
        const hook = (signature) =>
          page.request.post(base + "/api/revalidate", {
            data: body,
            headers: {
              "X-TonkaGo-Timestamp": stamp,
              "X-TonkaGo-Signature": signature,
            },
          });
        assert.equal((await hook("invalid")).status(), 401);
        assert.equal((await hook(sig)).status(), 204);
        assert.equal(
          (await page.request.post(base + "/api/preview")).status(),
          403,
        );
        const enabled = await page.request.post(base + "/api/preview", {
          headers: { Authorization: "Bearer " + secret },
        });
        assert.equal(enabled.status(), 204);
        const cookies = await page.context().cookies();
        const cookie = cookies
          .filter(
            (c) => c.name === "tg_preview" || c.name === "__prerender_bypass",
          )
          .map((c) => c.name + "=" + c.value)
          .join("; ");
        const draft = await fetch(base, { headers: { cookie } });
        assert((await draft.text()).includes("Draft"));
        await page.context().clearCookies();
        console.log("Next preview and signed revalidation OK");
      },
    );
    await start(
      ["examples/nuxt/.output/server/index.mjs"],
      { NUXT_TONKAGO_URL: url, NUXT_TONKAGO_KEY: key },
      async (base) => {
        await check("Nuxt", base);
        for (const name of ["react", "vue"]) {
          const folder = "examples/" + name + "/dist/";
          await page.route(base + "/" + name, (route) =>
            route.fulfill({ body: readFileSyncText, contentType: "text/html" }),
          );
          const readFileSyncText = await readFile(
            folder + "index.html",
            "utf8",
          );
          await page.route(base + "/assets/*", async (route) => {
            const file = new URL(route.request().url()).pathname
              .split("/")
              .pop();
            if (!/^[a-zA-Z0-9_-]+\.js$/.test(file)) return route.abort();
            await route.fulfill({
              body: await readFile(folder + "assets/" + file),
              contentType: "text/javascript",
            });
          });
          await check(name, base + "/" + name);
          await page.unrouteAll({ behavior: "wait" });
        }
      },
    );
  } finally {
    await page.close();
  }
}
