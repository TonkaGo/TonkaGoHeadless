# TonkaGoHeadless

Private development branch. Apache-2.0. No published artifacts.

## Delivery contract and implementation plan

The Core mounts public routes below /b/headless/v1. Use an external proxy for a different prefix.
The first slice exposes document identity only. GET /documents/{id} and GET /resolve?path=/about
return the same JSON object with id, path and language. Paths are exact Core paths.
Errors use {"error":"not_found"} (404, including denied), invalid input (400)
or unavailable (503). Responses use no-store.

| Caller | Document identity | Content, assets and objects | Draft |
|---|---|---|---|
| Anonymous | Explicit IDs within one configured site and language, published, readable by a dedicated restricted user | Denied | Denied |
| Bearer token | Same as anonymous until token support | Denied | Denied |
| Studio session | Same public rules | Denied | Denied |

1. Register the bundle and verify both lookups against Core interfaces. Use the existing
   rights-scoped iterator. Measure scans before enabling high traffic.
2. Review a separate Core branch for a consistent published snapshot with site and visibility checks.
   DocumentEditables can return drafts. Never use it for delivery. Verify ancestor visibility,
   path uniqueness and asset policy in isolated PostgreSQL tests before production use.
   Add typed serializers with unknown fields omitted, then asset references and pagination.
3. Add scoped applications, token revocation, class and field grants, per-relation checks,
   navigation, SEO, languages and Studio controls. Rate limit before adding scoped caches.
4. Generate SDK types from validated OpenAPI, then test React and Next.js examples.
5. Add separate short-lived preview grants, signed webhooks, revalidation and origin-checked editing.

Keep project notes here to avoid disclosing private work in public repositories.

## Local registration

Use Go 1.27.5 with Core v0.3.0-beta.1. In a project with private repository access,
add the local module to your Go workspace and import github.com/TonkaGo/TonkaGoHeadless
as headless. Pass this option to tonkago.Run with values from project configuration.

```go
tonkago.WithBundle(headless.New(headless.Config{
    ReaderID: readerID, Site: siteKey, Language: language, DocumentIDs: allowedIDs,
}))
```

Use a dedicated active non-admin user. Every selected identity is public to any caller.
Use one deployment per configured audience. Bundle() disables delivery.
Run go test ./... for handler tests with Core test identities and a simulated host.
