// Address individual plain text nodes, including repeated bricks.
export function visualField(name: string, key: string, brickId = "") {
  return { "data-tonkago-field": JSON.stringify([name, brickId, key]) };
}

export function connectVisualEditor(studioOrigin: string, documentId: number) {
  const url = new URL(studioOrigin);
  if (
    url.origin !== studioOrigin ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )) ||
    !Number.isSafeInteger(documentId) ||
    documentId <= 0
  )
    throw Error("Invalid Studio context");
  if (window.parent === window) return () => {};
  const send = (type: string, detail: object = {}) =>
    window.parent.postMessage(
      { type, id: documentId, ...detail },
      studioOrigin,
    );
  const controls = new Map<
    HTMLElement,
    { original: string; field: string; edit: () => void }
  >();
  function receive(e: MessageEvent) {
    if (
      e.origin !== studioOrigin ||
      e.source !== window.parent ||
      e.data?.id !== documentId ||
      e.data.type !== "tonkago.fields" ||
      !Array.isArray(e.data.values)
    )
      return;
    const fields = new Map<string, string>(e.data.values);
    document
      .querySelectorAll<HTMLElement>("[data-tonkago-field]")
      .forEach((node) => {
        const field = node.dataset.tonkagoField!;
        const value = fields.get(field);
        if (
          typeof value !== "string" ||
          node.childElementCount ||
          node.closest(
            "a,button,form,script,style,textarea,iframe,object,svg",
          ) ||
          ![
            "P",
            "DIV",
            "SPAN",
            "H1",
            "H2",
            "H3",
            "H4",
            "H5",
            "H6",
            "LI",
            "BLOCKQUOTE",
          ].includes(node.tagName)
        )
          return;
        if (!controls.has(node)) {
          const edit = () =>
            send("tonkago.edit", { field, text: node.innerText });
          controls.set(node, { field, original: node.textContent ?? "", edit });
          node.contentEditable = "plaintext-only";
          node.setAttribute("data-tonkago-editing", "");
          node.addEventListener("input", edit);
        }
        if (document.activeElement !== node) node.textContent = value;
      });
  }
  window.addEventListener("message", receive);
  send("tonkago.ready");
  return () => {
    window.removeEventListener("message", receive);
    for (const [node, { original, edit }] of controls) {
      node.removeEventListener("input", edit);
      node.removeAttribute("contenteditable");
      node.removeAttribute("data-tonkago-editing");
      node.textContent = original;
    }
  };
}
