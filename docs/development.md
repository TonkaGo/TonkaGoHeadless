# Developer guide

## Applications and access

The management routes live under /admin/plugins/headless. They use the Studio
session, the Core plugin guard and the headless.manage permission. Only
administrators create applications, issue keys, change the limits of a key
and choose the reader, scopes, actions, folders and origins. A role with
headless.manage can choose documents, assets and document fields that the user
may view, disable an application, revoke its keys and read the request log.
A role limited to one website sees only the applications of that website.
The active reader must be a non-admin user.
The API checks current user rights on each call. System access is never used.
Only the bundle migration tables store policies, key hashes and counters.

Application configuration is versioned. A concurrent save returns 409.
Reload and reconcile your edits. Disable the application to block all its
keys. A key is further restricted to issued scopes, up to 20 IP
addresses or networks, a quota per minute and an expiry date. Administrators
change addresses and quota later without replacing the key. Regular keys last 1–365 days. Rotate by issuing the replacement,
switching callers, then revoking the old key. Revoke unused keys before
expanding field access. Existing keys inherit changes within their scopes.

Send Authorization with the Bearer scheme. The protected base path is
/b/headless/v1/api. The two legacy anonymous identity routes under
/b/headless/v1 require explicit ReaderID, Site, Language and DocumentIDs
in Go configuration. Their settings are independent from managed applications.
Bundle() leaves these anonymous routes disabled.

| Scope | Routes relative to the protected base | Rules |
|---|---|---|
| documents | GET /documents, /documents/{id}, /resolve?path=/welcome, /navigation, /sitemap | Published, allowed ID, exact site and language |
| preview | GET /preview/{id} | Dedicated 15-minute key and document save rights |
| objects | GET /objects, /objects/{id} | Published, configured class and folder, read projection |
| create | POST /objects | User create rights, server-generated key, draft |
| update | PATCH /objects/{id} | Save rights, class and folder check, partial draft update |
| assets | GET /assets, /assets/{id} | Explicit IDs and asset view rights |
| upload | POST /assets | Raw PNG or JPEG, configured folder and Core upload rights |
| email | POST /emails | Published email document, view, publish and SMTP profile permission |
| schema | GET /schema | Configured class, field names and public projection rules |

POST /actions/{name} dispatches one Studio-defined alias for create, upload
or email. The same scope, payload and validation as the direct operation apply.
No code or URLs execute from Studio configuration. For example, map contact to
create and send a form from a trusted server using client.actions.run.
An alias does not narrow access to the underlying route.

## Content and rendering

Lists accept page starting at 1 with 50 entries. Navigation and sitemap are
flat projections of allowed published documents. Create navigation links from
their path and label. SEO title and description accompany full pages.
Resolve uses the exact stored path. The Core checks publication before and
after reading live values. This is not a transactionally consistent snapshot.

For plain editables, select the editable name and a comma-separated list of
data keys. For a hero brick choose brick:hero with headline, text. The bundle
reads ordered block entries from areas:<name>. Each projected brick contains
area, id, type and fields. Unknown bricks, unsupported editables and nested
objects are omitted. Treat field values as untrusted text. Validate URL
schemes before rendering links. Never inject HTML from a field.

Use TonkaGoPage with document, components and an optional area in either
@tonkago/react or @tonkago/vue. Register the exact brick type keys. The
examples supply Hero and Text. The React client hook lives in
@tonkago/react/client. Vue exports useDocument. Use a same-origin server
adapter for client requests. The SDK rejects privileged keys in the browser.

Each application targets one site and language. Use separate
applications for different audiences. Object folders and asset IDs are
explicit shared resources. The site name does not automatically isolate them.

## Writes

JSON bodies are limited to 64 KiB. A create or update body looks like
`{"data":{"title":"New title"}}`. Configure the object folder ID and matching
absolute path. The class selector stores the canonical key. Allow only the
fields needed for this integration. Passwords, relations, locked writes,
localized object fields and complex values are outside the supported subset.
The Core import service merges supplied changes and validates them.
Append ?dry_run=true to an object write to validate without saving.
Review automatic hooks before enabling writes.

For image upload send raw bytes. The limits are 5 MiB, 8192 pixels per side
and 12 million pixels total. The Core imports and names the file. A new ID
must be explicitly approved to appear in the metadata API. For private
material use separate protected infrastructure.

Mail accepts `{"variables":{"name":"Example"}}`. The published document
defines the recipients. The application selects that document and permitted
variable names. Headers and recipient overrides are rejected. Values containing
line breaks or angle brackets are rejected. Do not automatically retry emails
or creates after an ambiguous failure.

## SDKs and examples

Use Node 24.17 and Bun 1.4.5 with bun install --frozen-lockfile --ignore-scripts.
Run bun scripts/create.mjs next my-site to copy a starter into examples/my-site.
Available templates are next, nuxt, react and vue. Keep generated work inside
the local workspace. With a schema key run bun packages/cli/src/index.ts
types.ts to generate a new file of allowed property names and scalar types.
It refuses to overwrite existing files.

Next reads TONKAGO_API_URL and TONKAGO_API_KEY. Nuxt reads NUXT_TONKAGO_URL
and NUXT_TONKAGO_KEY in private runtime config. React and Vue expect a server
route at /api/page. The Nuxt example provides it for /welcome. Use only public
content with these demo applications. All API responses use no-store.

The Next example uses TONKAGO_PREVIEW_KEY, TONKAGO_PREVIEW_ID and an independent
random TONKAGO_PREVIEW_SECRET of at least 32 characters. A trusted integration
can POST to /api/preview with the preview secret as a bearer credential.
The server verifies the CMS preview key and issues a secure five-minute
HTTP-only ticket with Draft Mode. Use HTTPS. Never expose that shared secret
in a frontend. The SDK includes a window message listener that checks the
embedding window, origin and document ID. The Studio editor does not yet
send interactive selection events.

## Webhooks

Pass Config.Webhook to headless.New with an HTTPS URL, a random Secret of at
least 32 characters and explicit Documents. Store secrets outside Git.
The Core event bus handles retries for document.publish, document.unpublish
and document.delete. Delivery contains only event, id and document. Deduplicate
by event ID. The signature is hexadecimal HMAC-SHA256 over the Unix timestamp,
a dot and the exact body. Headers are X-TonkaGo-Timestamp and X-TonkaGo-Signature.
The Next example verifies signatures within five minutes at /api/revalidate
using TONKAGO_WEBHOOK_SECRET and revalidates the root. Revalidation is idempotent.
The sender uses the Core public client, rejects local targets and follows no redirects.

## Operational troubleshooting

* 401 indicates missing, expired or revoked credentials. Check database health
  if all keys fail together.
* 403 indicates an unavailable grant, network mismatch or disabled application.
  A hidden resource may return 404. An unavailable live interface returns 503.
* 429 means a shared peer or key quota is exhausted. Respect Retry-After.
  Peer buckets default to 120 tokens refilling at two per second and use
  4096 hashed slots, IPv4 addresses or IPv6 /64 networks. Collisions share
  capacity. The per-key counter uses PostgreSQL and a fixed one-minute period.
* A saturated process returns 503 with Retry-After. The default concurrency
  limit is eight. One key uses at most half of these slots.
* Behind a reverse proxy, set TONKAGO_TRUSTED_PROXIES to its address. Otherwise
  all visitors share one quota and the network of a key sees only the proxy.
  X-Forwarded-For from any other sender is ignored. If the address is unknown,
  a key with a network is refused.
* 408 means that an image upload took longer than 30 seconds to arrive. A JSON
  body that arrives too slowly returns 400. File downloads end after 30 seconds.
* The Studio request log contains the most recent 200 route patterns, keys
  (application, name and number, never the secret), times,
  durations and statuses per process. Restart clears it. No credentials,
  parameters, request bodies or response payloads are recorded there.

## Visual editing

1. Serve the preview frontend at a dedicated HTTPS origin under your control.
   Route the published document path to its page, for example /welcome.
   The preview host must allow embedding by the Studio origin. Keep untrusted
   scripts, tracking and user-hosted applications off this origin. The browser
   shares approved draft text with the frontend and its scripts.
2. Configure the exact Studio origin without a path or trailing slash.
   Use VITE_STUDIO_ORIGIN when building React or Vue, TONKAGO_STUDIO_ORIGIN
   for Next.js and NUXT_PUBLIC_STUDIO_ORIGIN for Nuxt. These are origins
   only. Keep delivery and preview keys on the server.
3. In Studio enable the application, Preview and Inline drafts. Set Preview
   origin (HTTPS) to the frontend origin. This is distinct from the CORS list.
   Approve the document ID and choose the text fields. Open API map, Documents,
   Inline drafts, Visual preview.
4. Click the heading in the embedded page and type. The Studio text field
   reflects the edit. Use Save draft to persist it. Closing without saving
   discards local edits. If another editor saved first, copy your input before
   reloading. Publishing remains a separate action.

For custom components, spread the attributes returned by
`visualField("headline", "text")` on a text-only heading. For a brick use
`visualField("areas:" + area, "headline", id)` with its stable brick ID.
Call `connectVisualEditor(studioOrigin, document.id)` after rendering and
call its returned cleanup function on unmount. Use the examples for the
framework lifecycle. Only marked plain text is editable. Avoid interactive
elements, nested markup and raw HTML rendering. Style editable nodes with
the selector [data-tonkago-editing].

The frame uses a separate origin. Both sides verify the other window,
origin and document ID. The frontend can propose changes to listed fields.
Only Studio can save through its authenticated session with the CSRF header
and document base version. Studio rechecks the application revision before
sending text and before saving. After changing settings, reopen the map.

For combined object and mail actions use client.actions.validate(name, payload)
before client.actions.run(name, payload). A dry run never sends mail. An upload
or standalone mail action rejects the dry_run parameter.
