import { connectVisualEditor, visualField } from "@tonkago/headless";
import { createApp, h } from "vue";
import { TonkaGoPage, Hero, Text } from "@tonkago/vue";
const page = await (await fetch("/api/page")).json();
createApp({
  render: () =>
    h("article", [
      h("h1", visualField("headline", "text"), page.fields.headline?.text),
      h(TonkaGoPage, {
        document: page,
        components: { hero: Hero, text: Text },
      }),
    ]),
}).mount("#root");

if (import.meta.env.VITE_STUDIO_ORIGIN)
  connectVisualEditor(import.meta.env.VITE_STUDIO_ORIGIN, page.id);
