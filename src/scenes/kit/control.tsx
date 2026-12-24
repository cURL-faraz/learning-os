import type { ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Without it, the button submits its form. */
  onPress?: () => void;
  isOff?: boolean;
  isExpanded?: boolean;
}

/** Stays focusable when it is off, so keyboard focus is not lost at either end. */
export function Control({ children, onPress, isOff = false, isExpanded }: Props) {
  return (
    <button
      type={onPress ? "button" : "submit"}
      aria-disabled={isOff || undefined}
      aria-expanded={isExpanded}
      onClick={isOff ? undefined : onPress}
      className="border-edge text-ink min-h-11 cursor-pointer rounded-lg border px-4 font-medium transition-colors aria-disabled:cursor-default aria-disabled:opacity-50"
    >
      {children}
    </button>
  );
}
