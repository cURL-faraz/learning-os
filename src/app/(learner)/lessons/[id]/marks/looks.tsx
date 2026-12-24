import type { ReactNode } from "react";
import type { Mark, Meaning } from "@/marks";

export const meaningNames: Record<Meaning, string> = { "key-idea": "Key idea", example: "Example", confusing: "Confusing" };
export const meaningList = Object.keys(meaningNames) as Meaning[];

export const nameOf = (mark: Mark) => (mark.kind === "stop" ? "You stopped here" : meaningNames[mark.meaning]);

const shapes: Record<Meaning | "stop", ReactNode> = {
  "key-idea": <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />,
  example: <path d="M2 2h8v8H2zM6 12.5V14h8V6h-1.5" />,
  confusing: <path d="M5 5.6a3 3 0 1 1 4.3 2.7c-.9.5-1.3 1-1.3 2.1M8 13.4v.2" />,
  stop: <path d="M4 14.5v-13h8.5L10 5l2.5 3.5H4" />,
};
const colours: Record<Meaning | "stop", string> = {
  "key-idea": "stroke-key-idea fill-key-idea-soft",
  example: "stroke-example fill-example-soft",
  confusing: "stroke-confusing fill-none",
  stop: "stroke-focus fill-focus",
};

/** A shape for each meaning, so that none is told by its colour alone. */
export function MarkIcon({ look }: { look: Meaning | "stop" }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={`size-4 shrink-0 stroke-[1.5] ${colours[look]}`} strokeLinejoin="round" strokeLinecap="round">
      {shapes[look]}
    </svg>
  );
}
export const lookOf = (mark: Mark) => (mark.kind === "stop" ? "stop" : mark.meaning);
