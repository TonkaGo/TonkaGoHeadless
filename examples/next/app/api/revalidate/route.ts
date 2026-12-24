import { verifyPublication } from "@tonkago/next";
import { revalidatePath } from "next/cache";
export async function POST(request: Request) {
  const size = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(size) || size < 1 || size > 4096)
    return new Response(null, { status: 413 });
  const body = await request.text();
  if (
    !verifyPublication(
      request.headers,
      body,
      process.env.TONKAGO_WEBHOOK_SECRET ?? "",
    )
  )
    return new Response(null, { status: 401 });
  revalidatePath("/");
  return new Response(null, { status: 204 });
}
