import { test, expect } from "bun:test";
import { createClient, DeliveryError, type Page } from "./headless/src";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { h } from "vue";
import { renderToString } from "vue/server-renderer";
import * as react from "./react/src";
import * as vue from "./vue/src";
const doc: Page = {
  id: 1,
  path: "/",
  language: "en",
  fields: {},
  seo: { title: "", description: "" },
  bricks: [
    { area: "body", id: "a", type: "hero", fields: { headline: "<script>" } },
    { area: "body", id: "b", type: "constructor", fields: {} },
  ],
};
test("React and Vue escape text and skip unknown types", async () => {
  const markup = renderToStaticMarkup(
    createElement(react.TonkaGoPage, {
      document: doc,
      components: { hero: react.Hero },
    }),
  );
  expect(markup).toBe(
    '<h1 data-tonkago-field="[&quot;areas:body&quot;,&quot;a&quot;,&quot;headline&quot;]">&lt;script&gt;</h1>',
  );
  const html = await renderToString(
    h(vue.TonkaGoPage, { document: doc, components: { hero: vue.Hero } }),
  );
  expect(html).toContain(markup);
});
test("path encoding and no-store", async () => {
  const client = createClient({
    baseUrl: "https://example.test/v1/api",
    fetcher: async (url, init) => {
      expect(String(url)).toEqual(
        "https://example.test/v1/api/resolve?path=%2Fde%3Fx%3D1",
      );
      expect(init?.redirect).toBe("error");
      expect(init?.cache).toBe("no-store");
      return Response.json(doc);
    },
  });
  expect(await client.documents.resolve("/de?x=1")).toEqual(doc);
});
test("HTTP errors preserve retry information", async () => {
  const client = createClient({
    baseUrl: "https://example.test",
    fetcher: async () =>
      new Response("", { status: 429, headers: { "Retry-After": "1" } }),
  });
  try {
    await client.objects.list();
    throw Error();
  } catch (e) {
    expect(e).toBeInstanceOf(DeliveryError);
    expect(e.retryAfter).toBe("1");
  }
});
test("reject cleartext transport", () =>
  expect(() => createClient({ baseUrl: "http://example.test" })).toThrow());
test("generated scopes and action routing", async () => {
  const client = createClient({
    baseUrl: "https://example.test/api",
    fetcher: async (url, init) => {
      expect(String(url)).toEqual("https://example.test/api/actions/contact");
      expect(init?.method).toBe("POST");
      return Response.json({ id: 42 });
    },
  });
  expect(() => client.actions.run("../secret", { data: {} })).toThrow();
  expect(
    await client.actions.run("contact", { data: { name: "Example" } }),
  ).toEqual({ id: 42 });
});
