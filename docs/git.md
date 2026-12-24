# Private beta workflow

Use a feature branch and verify TonkaGo/TonkaGoHeadless is PRIVATE before
each push. Keep SDK workspaces private. CI runs tests and builds only.
The generic Core interface is reviewed separately on rc/published-content.
The module pins its commit. Never add private dependencies, test data or
project references to public Core, Studio, Skeleton, Docs or Dev repositories.
Do not publish tags, releases, images or packages without explicit approval.
