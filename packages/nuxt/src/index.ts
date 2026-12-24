import { createClient } from "@tonkago/headless";
export function serverClient(config: {
  tonkagoUrl: string;
  tonkagoKey: string;
}) {
  if (!config.tonkagoUrl || !config.tonkagoKey)
    throw Error("Missing private runtime config");
  return createClient({
    baseUrl: config.tonkagoUrl,
    apiKey: config.tonkagoKey,
  });
}
