import { start } from "./frontends.mjs";
import { build } from "vite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Use the built frontends in a second origin without sending traffic off machine.
export async function visual(page, base, doc, publicPage, key) {
  const origin = "https://preview.example.test";
  async function interact(framework) {
    await page.getByRole("button", { name: "Inline drafts" }).click();
    await page.getByRole("button", { name: "Visual preview" }).click();
    const frame = page.frameLocator(".draft-frame");
    const heading = frame.locator("h1[data-tonkago-editing]");
    await heading.waitFor();
    assert.equal(await heading.textContent(), "Draft");
    await page.evaluate(
      (id) =>
        window.postMessage(
          {
            type: "tonkago.edit",
            field: JSON.stringify(["headline", "", "text"]),
            id,
            text: "Wrong source",
          },
          location.origin,
        ),
      doc.id,
    );
    await heading.evaluate((_, id) => {
      for (const [target, field] of [
        [id + 1, "headline"],
        [id, "private"],
      ])
        window.parent.postMessage(
          {
            type: "tonkago.edit",
            id: target,
            field: JSON.stringify([field, "", "text"]),
            text: "Ignored",
          },
          "*",
        );
    }, doc.id);
    await page.waitForTimeout(40);
    assert.equal(
      await page.locator(".draft-text").first().inputValue(),
      "Draft",
    );
    await heading.fill("Inline " + framework);
    await page.locator(".draft-text").first().waitFor();
    assert.equal(
      await page.locator(".draft-text").first().inputValue(),
      "Inline " + framework,
    );
    await page.locator(".draft-text").first().fill("Edited draft");
    await frame.getByText("Edited draft", { exact: true }).waitFor();

    if (framework !== "vue") {
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await page.locator(".draft-frame").waitFor({ state: "detached" });
    }
    await page.unrouteAll({ behavior: "wait" });
    console.log(framework, "visual round trip");
  }
  for (const framework of ["next", "nuxt"]) {
    const next = framework === "next";
    const args = next
      ? [
          "node_modules/next/dist/bin/next",
          "start",
          "examples/next",
          "-H",
          "127.0.0.1",
        ]
      : ["examples/nuxt/.output/server/index.mjs"];
    const url = base + "/b/headless/v1/api/";
    const env = next
      ? {
          TONKAGO_API_URL: url,
          TONKAGO_API_KEY: key,
          TONKAGO_STUDIO_ORIGIN: base,
        }
      : {
          NUXT_TONKAGO_URL: url,
          NUXT_TONKAGO_KEY: key,
          NUXT_PUBLIC_STUDIO_ORIGIN: base,
        };
    await start(args, env, async (server) => {
      await page.route(origin + "/**", async (route) => {
        const u = new URL(route.request().url());
        const response = await fetch(server + u.pathname + u.search, {
          redirect: "error",
        });
        const body = Buffer.from(await response.arrayBuffer());
        assert(!body.includes(key));
        return route.fulfill({
          body,
          status: response.status,
          contentType:
            response.headers.get("content-type") || "application/octet-stream",
        });
      });
      await interact(framework);
    });
  }
  for (const framework of ["react", "vue"]) {
    const folder = process.env.HEADLESS_TMP + "/" + framework;
    await build({
      root: "examples/" + framework,
      logLevel: "error",
      define: { "import.meta.env.VITE_STUDIO_ORIGIN": JSON.stringify(base) },
      build: { outDir: folder },
    });
    await page.route(origin + "/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/page") return route.fulfill({ json: publicPage });
      if (/^\/assets\/[A-Za-z0-9_-]+\.js$/.test(path))
        return route.fulfill({
          body: await readFile(folder + path),
          contentType: "text/javascript",
        });
      if (path === doc.path)
        return route.fulfill({
          body: await readFile(folder + "/index.html"),
          contentType: "text/html",
        });
      return route.abort();
    });
    await interact(framework);
  }
}
