import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { TonkaGoPage, Hero, Text } from "@tonkago/react";
const documentData = await (await fetch("/api/page")).json();
createRoot(document.getElementById("root")!).render(
  h(
    "article",
    null,
    h("h1", null, documentData.fields.headline?.text),
    h(TonkaGoPage, {
      document: documentData,
      components: { hero: Hero, text: Text },
    }),
  ),
);
