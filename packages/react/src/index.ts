import { createElement as h, Fragment, type ComponentType } from "react";
import type { Brick, Page } from "@tonkago/headless";
export type Components = Record<string, ComponentType<Brick>>;
export function TonkaGoPage({
  document,
  components,
  area,
}: {
  document: Page;
  components: Components;
  area?: string;
}) {
  return h(
    Fragment,
    null,
    document.bricks.map((b) =>
      Object.hasOwn(components, b.type) && (!area || b.area === area)
        ? h(components[b.type], { ...b, key: b.area + ":" + b.id })
        : null,
    ),
  );
}
export function Text({ fields }: Brick) {
  return h("p", null, String(fields.text ?? ""));
}
export function Hero({ fields }: Brick) {
  return h("h1", null, String(fields.headline ?? ""));
}
