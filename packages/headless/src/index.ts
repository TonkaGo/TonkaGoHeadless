export type Scalar = string | number | boolean;
export type Fields = Record<string, Scalar>;
export interface Brick {
  id: string;
  type: string;
  area: string;
  fields: Fields;
}
export interface Listing {
  id: number;
  path: string;
  language: string;
  label: string;
}
export interface Page extends Omit<Listing, "label"> {
  fields: Record<string, Fields>;
  bricks: Brick[];
  seo: { title: string; description: string };
}
export interface Asset {
  id: number;
  filename: string;
  mime: string;
  width: number;
  height: number;
}
export interface Entry<T = Fields> {
  id: number;
  class: string;
  data: T;
  relations?: Record<string, Entry<T>[]>;
}
export class DeliveryError extends Error {
  constructor(
    public status: number,
    public retryAfter: string | null,
  ) {
    super("Delivery HTTP " + status);
  }
}
export function createClient(options: {
  baseUrl: string;
  apiKey?: string;
  fetcher?: typeof fetch;
}) {
  if (options.apiKey && typeof window !== "undefined")
    throw Error("Use a server-side client for API keys");
  const root = new URL(options.baseUrl);
  if (
    root.username ||
    root.password ||
    root.search ||
    root.hash ||
    !(
      root.protocol === "https:" ||
      (root.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(root.hostname))
    )
  )
    throw Error("Invalid API origin");
  root.pathname = root.pathname.replace(/\/?$/, "/");
  const headers = new Headers();
  if (options.apiKey) headers.set("Authorization", "Bearer " + options.apiKey);
  async function request<T>(
    route: string,
    method = "GET",
    payload?: unknown,
  ): Promise<T> {
    const h = new Headers(headers);
    const binary = payload instanceof Blob;
    if (payload !== undefined && !binary)
      h.set("Content-Type", "application/json");
    const res = await (options.fetcher ?? fetch)(new URL(route, root), {
      method,
      headers: h,
      body: binary ? payload : JSON.stringify(payload),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok)
      throw new DeliveryError(res.status, res.headers.get("Retry-After"));
    if (route.startsWith("files/")) return (await res.blob()) as T;
    return res.json();
  }
  function id(n: number) {
    if (!Number.isSafeInteger(n) || n < 1) throw Error("Invalid ID");
    return n;
  }
  return {
    documents: {
      get: (n: number) => request<Page>("documents/" + id(n)),
      resolve: (path: string) =>
        request<Page>("resolve?path=" + encodeURIComponent(path)),
      list: (page = 1) => request<Listing[]>("documents?page=" + id(page)),
      preview: (n: number) => request<Page>("preview/" + id(n)),
    },
    navigation: (page = 1) => request<Listing[]>("navigation?page=" + id(page)),
    sitemap: (page = 1) => request<Listing[]>("sitemap?page=" + id(page)),
    objects: {
      list: <T = Fields>(page = 1) =>
        request<Entry<T>[]>("objects?page=" + id(page)),
      get: <T = Fields>(n: number) => request<Entry<T>>("objects/" + id(n)),
      create: (data: Fields) =>
        request<{ id: number }>("objects", "POST", { data }),
      update: (n: number, data: Fields) =>
        request<{ id: number }>("objects/" + id(n), "PATCH", { data }),
    },
    files: { get: (n: number) => request<Blob>("files/" + id(n)) },
    assets: {
      get: (n: number) => request<Asset>("assets/" + id(n)),
      list: (page = 1) => request<Asset[]>("assets?page=" + id(page)),
      upload: (body: Blob) => request<{ id: number }>("assets", "POST", body),
    },
    emails: {
      send: (variables: Fields) =>
        request<{ sent: boolean }>("emails", "POST", { variables }),
    },
    actions: {
      validate: (
        name: string,
        payload: { data: Fields; variables?: Fields },
      ) => {
        if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name))
          throw Error("Invalid action");
        return request<{ dryRun: true; action: string }>(
          "actions/" + name + "?dry_run=true",
          "POST",
          payload,
        );
      },
      run: (
        name: string,
        payload:
          { data: Fields; variables?: Fields } | { variables: Fields } | Blob,
      ) => {
        if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name))
          throw Error("Invalid action");
        return request<{ id: number; sent?: boolean } | { sent: true }>(
          "actions/" + name,
          "POST",
          payload,
        );
      },
    },
    schema: () =>
      request<{
        class: string;
        read: string[] | null;
        write: string[] | null;
        fields: Record<string, string[]> | null;
      }>("schema"),
  };
}
export type Client = ReturnType<typeof createClient>;

// Accept refresh events only from the exact embedding Studio window.
export function listenForPreview(
  studioOrigin: string,
  documentId: number,
  refresh: () => void,
) {
  if (new URL(studioOrigin).origin !== studioOrigin || window.parent === window)
    throw Error("Invalid preview context");
  const receive = (event: MessageEvent) => {
    if (
      event.origin === studioOrigin &&
      event.source === window.parent &&
      event.data?.type === "tonkago.refresh" &&
      event.data?.id === documentId
    )
      refresh();
  };
  window.addEventListener("message", receive);
  return () => window.removeEventListener("message", receive);
}
export { connectVisualEditor, visualField } from "./visual";
