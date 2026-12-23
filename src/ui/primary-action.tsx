import Link from "next/link";
import type { ReactNode } from "react";

// One per screen: the thing to do next.
const look =
  "bg-focus text-on-focus inline-flex cursor-pointer items-center justify-center gap-3 rounded-lg px-6 font-medium transition-[filter] hover:brightness-110";
const quietLook =
  "border-edge hover:border-focus bg-paper inline-flex cursor-pointer items-center justify-center gap-3 rounded-lg border px-6 font-medium transition-colors";
const normal = "min-h-12";

interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  /** Steps back while something else on the screen is the thing to do next. */
  isQuiet?: boolean;
}

/** Submits its form, unless it is given something else to do. */
export function PrimaryButton({ children, onClick, isQuiet = false }: ButtonProps) {
  return (
    <button type={onClick ? "button" : "submit"} onClick={onClick} className={`${isQuiet ? quietLook : look} ${normal}`}>
      {children}
    </button>
  );
}

/** `large` is for a screen whose whole point is this one link. */
export function PrimaryLink({ href, children, size }: { href: string; children: ReactNode; size?: "large" }) {
  return (
    <Link href={href} className={`${look} ${size === "large" ? "min-h-16 min-w-48 text-xl" : normal}`}>
      {children}
    </Link>
  );
}
