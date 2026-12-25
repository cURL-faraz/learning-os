import type { ReactNode } from "react";

/** What can wait, behind its name. */
export function Folded({ name, isOpen = false, children }: { name: string; isOpen?: boolean; children: ReactNode }) {
  return (
    <details open={isOpen}>
      <summary className="text-muted hover:text-ink min-h-11 cursor-pointer py-2.5">{name}</summary>
      {children}
    </details>
  );
}
