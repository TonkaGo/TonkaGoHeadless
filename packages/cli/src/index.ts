import { createClient } from "@tonkago/headless";
import { writeFile } from "node:fs/promises";
const { TONKAGO_API_URL, TONKAGO_API_KEY } = process.env;
if (!TONKAGO_API_URL || !TONKAGO_API_KEY)
  throw Error("Missing server configuration");
const schema = await createClient({
  baseUrl: TONKAGO_API_URL,
  apiKey: TONKAGO_API_KEY,
}).schema();
const keys = (fields: string[] | null) =>
  fields?.map((k) => JSON.stringify(k)).join(" | ") || "never";
const output = [
  'import type {Scalar} from "@tonkago/headless";',
  "export type ClassKey = " + JSON.stringify(schema.class) + ";",
  "export type ReadData = Partial<Record<" + keys(schema.read) + ", Scalar>>;",
  "export type WriteData = Partial<Record<" +
    keys(schema.write) +
    ", Scalar>>;",
  "export type ContentFields = {",
  ...Object.entries(schema.fields ?? {}).map(
    ([k, v]) =>
      JSON.stringify(k) + ": Partial<Record<" + keys(v) + ", Scalar>>;",
  ),
  "};",
];
await writeFile(
  process.argv[2] || "tonkago.generated.ts",
  output.join("\n") + "\n",
  { flag: "wx" },
);
