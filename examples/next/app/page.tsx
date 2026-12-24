import { Visual } from "./visual";
import { visualField } from "@tonkago/headless";
import { resolvePage, metadata } from "@tonkago/next";
import { createClient } from "@tonkago/headless";
import { Hero, Text, TonkaGoPage } from "@tonkago/react";
import { draftMode, cookies } from "next/headers";
import { createHmac } from "node:crypto";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return metadata(await resolvePage(["welcome"]));
}
async function read() {
  if ((await draftMode()).isEnabled) {
    const secret = process.env.TONKAGO_PREVIEW_SECRET ?? "";
    const key = process.env.TONKAGO_PREVIEW_KEY;
    const [nonce, until, id, tag] = (
      (await cookies()).get("tg_preview")?.value ?? ""
    ).split(".");
    if (
      secret.length >= 32 &&
      key &&
      id === process.env.TONKAGO_PREVIEW_ID &&
      Number(until) > Date.now() &&
      tag ===
        createHmac("sha256", secret)
          .update([nonce, until, id].join("."))
          .digest("hex")
    ) {
      return createClient({
        baseUrl: process.env.TONKAGO_API_URL!,
        apiKey: key,
      }).documents.preview(Number(id));
    }
  }
  return resolvePage(["welcome"]);
}
export default async function Home() {
  const document = await read();
  return (
    <main>
      <Visual
        origin={process.env.TONKAGO_STUDIO_ORIGIN ?? ""}
        id={document.id}
      />
      <h1 {...visualField("headline", "text")}>
        {document.fields.headline?.text}
      </h1>
      <TonkaGoPage
        document={document}
        components={{ hero: Hero, text: Text }}
      />
    </main>
  );
}
