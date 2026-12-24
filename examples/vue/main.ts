import { createApp, h } from "vue";
import { TonkaGoPage, Hero, Text } from "@tonkago/vue";
const page = await (await fetch("/api/page")).json();
createApp({
  render: () =>
    h("article", [
      h("h1", page.fields.headline?.text),
      h(TonkaGoPage, {
        document: page,
        components: { hero: Hero, text: Text },
      }),
    ]),
}).mount("#root");
