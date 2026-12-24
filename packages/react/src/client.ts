"use client";
import { useEffect, useState } from "react";
import type { Client, Page } from "@tonkago/headless";
export function useDocument(client: Client, path: string) {
  const [state, set] = useState<{
    client: Client;
    path: string;
    document?: Page;
    error?: unknown;
  }>();
  useEffect(() => {
    let active = true;
    set({ client, path });
    client.documents.resolve(path).then(
      (document) => {
        if (active) set({ client, path, document });
      },
      (error) => {
        if (active) set({ client, path, error });
      },
    );
    return () => {
      active = false;
    };
  }, [client, path]);
  return state?.client === client && state.path === path
    ? state
    : { client, path };
}
