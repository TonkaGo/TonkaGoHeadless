# TonkaGoHeadless 0.1.0-beta.2

Public beta of the optional TonkaGo content delivery bundle. Go 1.27.5, PostgreSQL 16
and Studio RC 1. The pinned Core commit adds an optional interface for
reading published documents. The stock RC 1 tag predates that interface.
The repository includes the SDK sources. npm packages and Docker images are unpublished.

## Try it

1. In your Go project, run `go get github.com/TonkaGo/TonkaGoHeadless@v0.1.0-beta.2`.
   Keep the Core dependency selected by Go or a compatible successor.
   The example command in cmd/check registers the bundle.
2. Import github.com/TonkaGo/TonkaGoHeadless as headless and add the following
   option to your existing application.

```go
err := tonkago.Run(os.Args[1:], os.Stdout, tonkago.WithBundle(headless.Bundle()))
```

3. Use the project's normal migration process on an isolated database.
   The Core installs the bundle's two migrations. Use a fresh verified backup
   before migrating a persistent instance. Build and serve the RC Studio
   distribution including plugin-ui.css and plugin-ui/controls-v1.js.
4. Create a dedicated active user with minimal workspace rights. In Studio,
   sign in as administrator and open **Structure → Headless**.
   Create an application with a user ID, exact site key, language and document
   IDs. Select Documents. For an input named headline, add a field row with
   the name headline and the read field text. Enable and save.
5. Under API keys choose the application and create a key with Documents only.
   Copy it immediately into the server secret store. The key cannot be recovered.
   Leave all other permissions off for this example.

![Studio application settings](docs/images/applications.png)

## Connect a server

Set TONKAGO_API_URL to the complete base URL ending in /b/headless/v1/api/
and TONKAGO_API_KEY to the server credential. Keep credentials out of browser
bundles, browser storage, public environment variables and URLs.

```ts
import { createClient } from "@tonkago/headless";

const client = createClient({
  baseUrl: process.env.TONKAGO_API_URL!,
  apiKey: process.env.TONKAGO_API_KEY!
});
const page = await client.documents.resolve("/welcome");
```

See the [developer guide](docs/development.md), [HTTP contract](openapi.json)
and [verification report](docs/testing.md). The examples and packages use local
Bun workspaces with registry publication disabled. No public package installation is required.

![Studio key manager](docs/images/keys.png)

## Scope of this beta

Applications have one audience, one object class and one object folder each.
The delivery format supports approved scalar fields and ordered bricks.
Asset metadata controls do not restrict the public file server. Upload public
images only. Object changes save drafts. Publishing remains a Studio operation.
The preview reads a saved draft of an existing published page.

Still outside this build are inline editing in external frontends,
application-specific CORS, configurable
multi-step workflows, persistent request analytics and distributed response
caching. Use a server integration for privileged operations.

## API map and logs

![Example application with a selected key and scope](docs/images/map.png)

Choose an application, a key and a scope to see matching HTTP routes and
named actions. The map describes configuration. Live requests also check
reader permissions, quotas, network restrictions and current content.
For documents, open the native Studio editor or preview in a separate tab.
Those links use the Studio session. They never carry an API key.

The Studio error log lists all sources by default. Select System or a bundle
to narrow the list. Headless reports failures using operation names and HTTP
status codes. Repeated reports for the same operation and status are grouped
for ten seconds. The next report includes suppressed occurrences. A final
quiet period can leave a suppressed count unreported. This is diagnostic
logging, unsuitable for exact request counts. Events and email stay separate.

## Relations and private files

Enter up to eight relation field names in Relations. Each eligible object
can return related records under `relations[field]` as an array. Expansion
uses the same reader, published state, class, folder and scalar allowlist.
It skips cycles and stops at two levels or 40 lookups per response.
A missing relation cannot be interpreted as proof that no link exists.

For private downloads supply a reader-aware `Config.PrivateFile` function.
It must check the reader against your private store before returning bytes.
Return nil for denied or missing IDs. Keep data outside public directories.
Allow explicit IDs in Studio and grant the files scope to the application
and key. GET /b/headless/v1/api/files/{id} sends an uncached attachment up to
5 MiB. Use client.files.get(id) on the server. No provider is enabled by default.
Public image uploads remain public.
