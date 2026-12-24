import { serverClient } from "@tonkago/nuxt";
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  return serverClient(useRuntimeConfig(event)).documents.resolve("/welcome");
});
