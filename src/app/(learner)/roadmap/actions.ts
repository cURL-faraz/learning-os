"use server";

import { refresh } from "next/cache";
import { requireLearner } from "@/auth";
import { ContentSourceError, refreshContent } from "@/content";

export async function refreshVault(): Promise<void> {
  await requireLearner();
  try {
    await refreshContent();
  } catch (error) {
    // The vault was never read; the screen shows the same error when it loads again.
    if (!(error instanceof ContentSourceError)) throw error;
  }
  refresh();
}
