"use client";
import { useEffect } from "react";
import { connectVisualEditor } from "@tonkago/headless";
export function Visual({ origin, id }: { origin: string; id: number }) {
  useEffect(
    () => (origin ? connectVisualEditor(origin, id) : undefined),
    [origin, id],
  );
  return null;
}
