import { useEffect } from "react";
import { connectVisualEditor, visualField } from "@tonkago/headless";
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { TonkaGoPage, Hero, Text } from "@tonkago/react";
const documentData = await (await fetch("/api/page")).json();
createRoot(document.getElementById("root")!).render(
  h(
    "article",
    null,
    h(Editor),
    h(
      "h1",
      visualField("headline", "text"),
      documentData.fields.headline?.text,
    ),
    h(TonkaGoPage, {
      document: documentData,
      components: { hero: Hero, text: Text },
    }),
  ),
);

function Editor() {
  useEffect(() => {
    if (import.meta.env.VITE_STUDIO_ORIGIN)
      return connectVisualEditor(
        import.meta.env.VITE_STUDIO_ORIGIN,
        documentData.id,
      );
  }, []);
  return null;
}
