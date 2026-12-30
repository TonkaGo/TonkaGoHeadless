# Development status
- 2026.12.0 is the first stable version, released with Core and Studio 2026.12.0.
- Beta 3 passed both two-hour checks, browser integration and a separate source review. Retain the default limits and opt-in settings.
- Speed tests for a short page and a 40-brick page on loopback only. See docs/testing.md for test quotas and results.
- Isolated options on feat/isolated-options require explicit per-application activation. Keep the demo at the tested map commit.
- Feature branch feat/api-map adds the API map, Studio log integration, bounded relations and opt-in private file delivery.

- The GitHub repository is public. Verify visibility before every push. Keep npm publication disabled. No Docker publishing.
- Beta 3 adds visual text editing on Next, Nuxt, Vue and React. It needs the PublishedContentHost of Core rc.9.
- Use the Studio RC plugin controls and English, German, French, Italian and Spanish labels.
- Run the isolated suite in docs/testing.md. Keep credentials and project data outside the repository.
- See README.md for remaining limitations. No private uploads, rich text editing in external pages or automatic publishing.
