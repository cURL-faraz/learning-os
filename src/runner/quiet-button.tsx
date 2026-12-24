import type { ReactNode, Ref } from "react";

interface QuietButtonProps {
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
  onClick: () => void;
  /** The name, where only a picture shows. */
  label?: string;
  /** Still reachable, so focus stays, but does nothing. */
  isOff?: boolean;
  /** Without a border, for what is rarely needed. */
  isPlain?: boolean;
}

export function QuietButton({ ref, children, onClick, label, isOff = false, isPlain = false }: QuietButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-disabled={isOff || undefined}
      className={`hover:bg-line min-h-12 cursor-pointer rounded-lg px-4 transition-colors aria-disabled:cursor-default aria-disabled:border-dashed aria-disabled:hover:bg-transparent ${isPlain ? "text-muted hover:text-ink" : "border-edge aria-disabled:text-muted border"}`}
    >
      {children}
    </button>
  );
}
