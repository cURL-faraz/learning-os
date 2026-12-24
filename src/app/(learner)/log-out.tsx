"use client";

import { clearDrafts } from "./parked/drafts";

export function LogOut({ action }: { action: () => Promise<never> }) {
  return (
    <form action={action} onSubmit={clearDrafts}>
      <button type="submit" className="text-muted hover:text-ink min-h-11 cursor-pointer rounded px-1 transition-colors">
        Log out
      </button>
    </form>
  );
}
