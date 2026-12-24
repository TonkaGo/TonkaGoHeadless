# Beta release workflow

Verify the repository and visibility before each push. Work on a feature
branch and run the checks in testing.md. Update the bundle manifest, OpenAPI
info, workspace versions, changelog and status before a version change.
Use the tested commit on main for an immutable annotated beta tag. Mark the
GitHub release as a prerelease. Use a new version for corrections.

The repository is public. SDK sources and examples are available here.
Keep the package manifests private to prevent accidental npm publication.
Do not publish container images or registry packages without separate approval.
CI runs tests and builds only. Do not add private dependencies, credentials
or project data. The optional published-content Core interface is reviewed
separately on rc/published-content. The Go module pins its commit.
The API map integration tests pin the Studio log filter commit in CI.
Keep isolated options off the demo and release branches until separately reviewed.
