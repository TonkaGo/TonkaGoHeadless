# Development status
- headless.manage must never extend what a key can do. Check new policy fields against managerChange: unknown changes are refused.
- Use d.clientAddress for limits and address rules, never r.RemoteAddr. Read bodies with readBody.
- Speed tests for a short page and a 40-brick page on loopback only. See docs/testing.md for test quotas and results.
- Isolated options on feat/isolated-options require explicit per-application activation. Keep the demo at the tested map commit.
- Feature branch feat/api-map adds the API map, Studio log integration, bounded relations and opt-in private file delivery.

- The GitHub repository is public for the beta. Verify visibility before every push. Keep npm publication disabled. No Docker publishing.
- Beta 3 adds visual text editing on Next, Nuxt, Vue and React. It pins the generic Core published-content RC branch. No merge into Core main.
- Use the Studio RC plugin controls and English, German, French, Italian and Spanish labels.
- Run the isolated suite in docs/testing.md. Keep credentials and project data outside the repository.
- See README.md for remaining limitations. No private uploads, rich text editing in external pages or automatic publishing.
