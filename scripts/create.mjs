import { mkdir, cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const [framework, name] = process.argv.slice(2);
if (
  !["next", "nuxt", "vue", "react"].includes(framework) ||
  !name ||
  !/^[a-z][a-z0-9-]{0,63}$/.test(name)
)
  throw Error("Usage: bun scripts/create.mjs next|nuxt|react|vue project-name");
const from = fileURLToPath(
  new URL("../examples/" + framework + "/", import.meta.url),
);
const to = fileURLToPath(new URL("../examples/" + name + "/", import.meta.url));
await mkdir(to);
await cp(from, to, {
  recursive: true,
  force: false,
  errorOnExist: true,
  filter: (src) =>
    ![
      "dist",
      ".next",
      ".nuxt",
      ".output",
      "node_modules",
      "next-env.d.ts",
    ].includes(src.split(/[\\/]/).pop()) &&
    !src.split(/[\\/]/).pop().startsWith(".env"),
});
