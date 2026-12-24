# Change log

## Unreleased

- Allow several IP addresses and networks for each key, also without a prefix length.
- Change the quota and the addresses of an existing key in Studio.
- Show the application and key in the request log.
- Make headless.manage usable for roles. These users choose content that they may view, disable applications and revoke keys. Keys, reader and scopes stay with administrators.
- Count the quota per visitor and check the network of a key by the visitor address behind a trusted proxy. Before, all visitors behind a proxy shared one quota. Set TONKAGO_TRUSTED_PROXIES.
- End slow uploads and downloads after 30 seconds. One key uses at most half of the concurrent requests.

## v0.1.0-beta.3

- Trace key permissions and endpoint configuration on the API map.
- Report grouped delivery failures to the system log. The pinned Studio and Core revisions support separate error and event filters.
- Expand approved object links with depth and lookup limits. Deliver explicitly listed private downloads through a reader-aware provider.
- Opt into private revalidation, exact HTTPS origins, create-and-notify actions and versioned draft editing.
- Edit text in the actual React, Vue, Next.js or Nuxt page. Save explicitly in Studio. The visual editor requires an approved dedicated frontend origin.
- Reject unsupported dry runs. Verify partial failures, conflicting edits, origin isolation and authorization before conditional responses.

## v0.1.0-beta.2

First public beta of TonkaGoHeadless. Requires Go 1.27.5 and the pinned TonkaGo Core RC revision.

- Manage applications, API keys, a read-only API explorer and recent requests using TonkaGo Studio controls.
- Retrieve selected published documents, ordered bricks, scalar fields, SEO, assets and objects over JSON.
- Save object drafts, validate imports, upload public PNG or JPEG images and send approved email templates.
- Configure named actions, scoped credentials, per-key quotas and optional client networks.
- Use a separate preview key for saved drafts of published pages and signed publication notifications.
- Build the included TypeScript, React, Next.js, Vue and Nuxt sources and four example applications.

This is an evaluation release. Private file delivery, relational expansion,
full visual editing and multi-step actions remain outside the beta.
Use the developer guide and test report in the repository before enabling writes.

## v0.1.0-beta.1

Internal milestone with opt-in document identity lookups and burst protection.
