import { createClient, DeliveryError, type Page } from "@tonkago/headless";
import { notFound } from "next/navigation";
export function serverClient() {
  const { TONKAGO_API_URL, TONKAGO_API_KEY } = process.env;
  if (!TONKAGO_API_URL || !TONKAGO_API_KEY)
    throw Error("Missing server configuration");
  return createClient({ baseUrl: TONKAGO_API_URL, apiKey: TONKAGO_API_KEY });
}
export async function resolvePage(slug: string[] = []) {
  try {
    return await serverClient().documents.resolve(
      "/" + slug.map(encodeURIComponent).join("/"),
    );
  } catch (e) {
    if (e instanceof DeliveryError && e.status === 404) notFound();
    throw e;
  }
}
export function metadata(page: Page) {
  return { title: page.seo.title, description: page.seo.description };
}
export { verifyPublication } from "./webhook";
