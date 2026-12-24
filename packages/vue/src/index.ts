import { h, defineComponent, type Component, type PropType } from "vue";
import type { Page, Brick } from "@tonkago/headless";
export const TonkaGoPage = defineComponent({
  name: "TonkaGoPage",
  props: {
    document: { type: Object as PropType<Page>, required: true },
    components: {
      type: Object as PropType<Record<string, Component>>,
      required: true,
    },
    area: String,
  },
  setup(props) {
    return () =>
      props.document.bricks.map((b) =>
        Object.hasOwn(props.components, b.type) &&
        (!props.area || b.area === props.area)
          ? h(props.components[b.type], { ...b, key: b.area + ":" + b.id })
          : null,
      );
  },
});
export const Text = ({ fields }: Brick) => h("p", String(fields.text ?? ""));
export const Hero = ({ fields }: Brick) =>
  h("h1", String(fields.headline ?? ""));

import { shallowRef, watch, toValue, type MaybeRefOrGetter } from "vue";
import type { Client } from "@tonkago/headless";
export function useDocument(client: Client, path: MaybeRefOrGetter<string>) {
  const document = shallowRef<Page>(),
    error = shallowRef<unknown>();
  watch(
    () => toValue(path),
    (value, _, cleanup) => {
      let active = true;
      cleanup(() => {
        active = false;
      });
      document.value = undefined;
      error.value = undefined;
      client.documents.resolve(value).then(
        (page) => {
          if (active) document.value = page;
        },
        (cause) => {
          if (active) error.value = cause;
        },
      );
    },
    { immediate: true },
  );
  return { document, error };
}
