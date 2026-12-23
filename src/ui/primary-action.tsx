import Link from "next/link";
import type { ReactNode } from "react";

// One per screen: the thing to do next.
const look =
  "bg-focus text-on-focus inline-flex min-h-12 cursor-pointer items-center justify-center gap-3 rounded-lg px-6 font-medium transition-[filter] hover:brightness-110";

/** Submits its form, unless it is given something else to do. */
export function PrimaryButton({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button type={onClick ? "button" : "submit"} onClick={onClick} className={look}>
      {children}
    </button>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={look}>
      {children}
    </Link>
  );
}
