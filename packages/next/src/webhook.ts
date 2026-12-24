import { createHmac, timingSafeEqual } from "node:crypto";
export function verifyPublication(
  headers: Headers,
  body: string,
  secret: string,
) {
  const stamp = headers.get("X-TonkaGo-Timestamp") ?? "";
  const signature = headers.get("X-TonkaGo-Signature") ?? "";
  if (
    secret.length < 32 ||
    !/^\d{10}$/.test(stamp) ||
    Math.abs(Date.now() / 1000 - Number(stamp)) > 300 ||
    !/^\w{64}$/.test(signature)
  )
    return false;
  const expected = createHmac("sha256", secret)
    .update(stamp + "." + body)
    .digest("hex");
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
