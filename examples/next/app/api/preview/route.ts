import { draftMode, cookies } from "next/headers";
import { createClient } from "@tonkago/headless";
import { createHmac, randomBytes } from "node:crypto";
export async function POST(request: Request) {
  const secret = process.env.TONKAGO_PREVIEW_SECRET ?? "";
  const key = process.env.TONKAGO_PREVIEW_KEY;
  const id = Number(process.env.TONKAGO_PREVIEW_ID);
  if (
    secret.length < 32 ||
    request.headers.get("Authorization") !== "Bearer " + secret ||
    !key ||
    !Number.isSafeInteger(id) ||
    id <= 0
  )
    return new Response(null, { status: 403 });
  await createClient({
    baseUrl: process.env.TONKAGO_API_URL!,
    apiKey: key,
  }).documents.preview(id);
  const until = Date.now() + 300000;
  const nonce = randomBytes(16).toString("hex");
  const ticket = nonce + "." + until + "." + id;
  const tag = createHmac("sha256", secret).update(ticket).digest("hex");
  (await cookies()).set("tg_preview", ticket + "." + tag, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 300,
  });
  (await draftMode()).enable();
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
