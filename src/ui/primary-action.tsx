import Link from "next/link";
import type { ReactNode, Ref } from "react";

// One per screen: the thing to do next.
const look =
  "bg-focus text-on-focus inline-flex cursor-pointer items-center justify-center gap-3 rounded-lg px-6 font-medium transition-[filter] hover:brightness-110";
const quietLook =
  "border-edge hover:border-focus bg-paper inline-flex cursor-pointer items-center justify-center gap-3 rounded-lg border px-6 font-medium transition-colors";
const normal = "min-h-12";

interface ButtonProps {
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
  onClick?: () => void;
  /** Steps back while something else on the screen is the thing to do next. */
  isQuiet?: boolean;
  /** Still reachable, so focus stays, but shows that it waits. */
  isOff?: boolean;
  /** The id of the text that says why it is off. */
  describedBy?: string | undefined;
}

/** Submits its form, unless it is given something else to do. */
export function PrimaryButton({ ref, children, onClick, isQuiet = false, isOff = false, describedBy }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={onClick ? "button" : "submit"}
      aria-disabled={isOff || undefined}
      aria-describedby={describedBy}
      onClick={onClick}
      className={`aria-disabled:cursor-default aria-disabled:opacity-60 ${isQuiet ? quietLook : look} ${normal}`}
    >
      {children}
    </button>
  );
}

/** `large` is for a screen whose whole point is this one link. */
export function PrimaryLink({ href, children, size, prefetch }: { href: string; children: ReactNode; size?: "large"; prefetch?: false }) {
  return (
    <Link href={href} {...(prefetch === false && { prefetch })} className={`${look} ${size === "large" ? "min-h-16 min-w-48 text-xl" : normal}`}>
      {children}
    </Link>
  );
}
