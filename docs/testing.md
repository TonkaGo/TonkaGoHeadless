# Verification on 2026-12-24

The beta ran with the pinned Core RC change, the Studio RC 1 distribution,
PostgreSQL 16, Mailpit, Chromium, Node 24.17, Bun 1.4.5 and Go 1.27.5.
Tests used generated credentials, temporary data and loopback connections.
The developer demo and production site were not targets.

## Reproduce

Use the lockfile, Docker, a built Studio RC 1 and a clean shell.
Set STUDIO_DIST to the absolute distribution path when Studio is outside
the default sibling checkout. Set CAPTURE=yes only to refresh the English
light-mode screenshots. CI runs the same browser checks with the complete
Studio build.

```sh
go mod tidy -diff
go vet ./...
go test -race -count=1 ./...
golangci-lint run
govulncheck ./...
bun install --frozen-lockfile --ignore-scripts
bun audit
bun run check
bun run test
bun run build
node_modules/.bin/openapi-typescript openapi.json -o /tmp/headless-contract.d.ts
node_modules/.bin/playwright-core install chromium --only-shell
bash scripts/check.sh
```

## Observed results

* Nine Go tests, a fuzz seed and five SDK tests passed. Lint and dependency scans
  returned no findings on the final local run. The workspace pins tar 8.2.0
  and minimatch 11.0.22 to remove advisories in transitive tooling.
* The separate Core RC suite ran with a disposable PostgreSQL database
  and race detection. A regression test distinguished a live value from
  an edited draft, denied an unauthorized reader and rechecked unpublishing.
* The browser loaded the Studio pages with actual Studio controls, saved an
  application and issued a one-time key. The checks covered missing CSRF,
  insufficient scope, network restrictions, key quotas, disabled applications
  and revocation. Authorization tests do not constitute an independent audit.
* All four production builds rendered the same published input. A separate
  preview key returned the saved draft. The Next server verified draft cookies
  and accepted a signed refresh while rejecting an invalid signature.
* Object create, dry run, partial updates and field denial passed. A Studio
  publication was followed by another draft. The API continued serving the
  published value. A PNG upload passed, invalid data failed and the new
  asset required an explicit metadata grant.
* Mailpit received one message with the default email wrapper. An attempt
  to override recipients failed. No external mail service was connected.
  The outgoing webhook transport was simulated and the Next receiver ran
  locally. Project-specific bricks and templates were not installed.
  Brick filtering and safe rendering were tested with fixtures.

## Load and recovery

| Check | Accepted | Rate limited | Busy |
|---|---:|---:|---:|
| 3,000 requests, 32 workers, simulated reader, frozen quota clock | 120 | 2,880 | 0 |
| 360 requests, 12 workers, real RC and PostgreSQL, last local run | 60 | 275 | 25 |

The second burst took 190 ms. Setup and frontend checks had already used
some of the same peer budget. The key limit for that burst was 1,000 per
minute. All 36 interleaved Studio session checks succeeded. A follow-up
request succeeded after 1.2 seconds. The revoked credential then returned
401. A separate test checked one-token refill against real elapsed time.

The numbers describe a short burst on one machine. They do not establish
maximum throughput, long-run memory behaviour, resilience across replicas
or behaviour under production proxy and network conditions.

## Sustained checks and audit handoff

Run SOAK_SECONDS=180 bash scripts/check.sh after the builds. Each cycle
sends eight parallel requests and checks the Studio session. The isolated
run on 2026-12-24 completed 178 cycles with 444 successful deliveries and
980 quota responses. Studio remained available and delivery recovered
after 61 seconds. This is a multi-window sample, not a capacity estimate.

An independent reviewer should repeat the checks with a fresh database,
verify reader restrictions at every relation hop, inspect private storage
access and compare the visible event bundle keys across restricted roles.
Inspect log output for identifiers and verify that no credentials, request
bodies or query strings appear. Record the commit and test environment.
The included automated checks do not constitute independent review.

### Visual and workflow regression checks

The browser test routes preview.example.test to locally built Next.js,
Nuxt, React and Vue examples. It edits a heading in both directions, rejects
unexpected windows, document IDs and field names, checks dialog cleanup,
and verifies draft conflicts and configuration changes. It checks that the
published value stays unchanged. The script runs two applications with
different origins and removes a document while its key and old ETag exist.

A separate static review of the controls and their tests prompted these
checks. TestWorkflowDeliveryFailure verifies zero side effects during a dry
run and one saved draft with sent=false after a simulated mail failure.
An independent commercial audit or certification is outside these checks.

Use SOAK_SECONDS=7200 bash scripts/check.sh on Linux for a two-hour run.
The 95th percentile covers eight concurrent reads and a subsequent Studio
session check. It excludes the one-second pause. Memory is the Go server
resident set from /proc at the checkpoints, in KiB.

## Local delivery speed

Run HEADLESS_SPEED=yes bash scripts/check.sh for three rounds at 1, 4
and 8 concurrent reads, rotated between batches. Add HEADLESS_SPEED_PROFILE=eight
to run all nine batches at eight concurrent reads. Only the isolated
loopback check command and its generated key use a 16,000-per-minute
test budget. The production defaults remain 120 requests per minute per
peer with up to eight in flight. The benchmark does not target an existing site.

Local measurements on 2026-12-24 used a 140-byte published document over
loopback HTTP with keep-alive and PostgreSQL 16. Each response was parsed
and checked for the expected document and title. A 32-request warm-up and
the Studio health checks between blocks are excluded. Both soak tests were
running on the same machine. These figures are for this fixture and hardware.

| Parallel reads | Successful reads | Measured seconds | Successful reads/s | Median ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 4800 | 19.00 | 253 | 3.89 | 4.60 | 5.12 |
| 4 | 4800 | 5.39 | 890 | 4.43 | 5.10 | 5.48 |
| 8 | 4800 | 3.09 | 1553 | 5.07 | 5.88 | 6.39 |
| 8, separate run | 14400 | 9.46 | 1521 | 5.15 | 6.07 | 6.71 |

No measured request was throttled or failed. Production quotas, larger
documents, TLS, reverse proxies and network latency change those numbers.

To repeat with a longer page, set HEADLESS_SPEED_PAGE=article together
with HEADLESS_SPEED=yes and HEADLESS_SPEED_PROFILE=eight. The fixture
publishes 40 ordered text bricks with title, body and link fields.
Each response is checked for order, content and exclusion of a private
field. The 52,590-byte JSON response took 11.17 seconds for 14,400 successful
reads (1,289/s, p50 6.07 ms, p95 7.29 ms, p99 8.08 ms). This excludes image
downloads, frontend rendering and third-party requests.

## Two-hour observations on 2026-12-24

Each isolated instance used its own PostgreSQL and local mailbox. The
first run used the previous editor. The second included visual editing
and the workflow fixes. They overlapped on one machine and used the
default peer quota. They measure throttling and availability under that
quota. They cannot establish maximum sustained throughput.

| Build | Reads | HTTP 200 | HTTP 429 | HTTP 5xx | Successful Studio checks |
| --- | ---: | ---: | ---: | ---: | ---: |
| Earlier editor | 56,880 | 14,467 | 42,413 | 0 | 7,110 |
| Beta 3 | 56,880 | 14,469 | 42,411 | 0 | 7,110 |

For Beta 3, the p95 of a batch plus Studio check was 13.29 ms.
The Go process used 79,276 KiB RSS at the start and 48,788 KiB at the end.
After the 61-second cooldown, delivery succeeded. The separate 360-request
burst returned 72 successes, 241 quota responses and 47 temporary 503
responses. Recovery, key revocation and application shutdown checks passed.
The short speed profiles above use a different test quota.
