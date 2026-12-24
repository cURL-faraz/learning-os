"use client";

import { useState } from "react";
import type { Handoff } from "@/questions";

/** Opens the chat in a new tab, which learns nothing about this page. */
export function openHandoff({ url }: Handoff) {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.click();
}

const quiet = "border-edge hover:border-focus bg-paper inline-flex min-h-12 cursor-pointer items-center rounded-lg border px-4 transition-colors";

/** After "Ask": the app sends nothing, so it says what is left to do. */
export function HandoffNote({ handoff, name, onDone }: { handoff: Handoff; name: string; onDone?: (() => void) | undefined }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    navigator.clipboard.writeText(handoff.text).then(() => { setCopied(true); }, () => { setCopied(false); });
  };
  return (
    <div className="border-line grid grid-cols-1 gap-3 border-t pt-3">
      <p>
        <strong className="font-semibold">Not sent yet.</strong> {name} opens with your question typed in. Press Send there yourself.
      </p>
      {handoff.isShortened ? (
        <p><strong className="font-semibold">Shortened.</strong> All of it did not fit in the link. Copy has the whole: paste it there in place of what is typed in.</p>
      ) : (
        <p className="text-muted">Nothing typed in there? Copy the question and paste it.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <a href={handoff.url} target="_blank" rel="noopener noreferrer" className={quiet}>Open {name}</a>
        <button type="button" onClick={copy} className={quiet}>Copy the question</button>
        {onDone && <button type="button" onClick={onDone} className="hover:text-focus min-h-12 min-w-11 cursor-pointer rounded px-3 transition-colors">Close</button>}
      </div>
      <p role="status" className="text-muted empty:hidden">{copied === null ? "" : copied ? "Copied." : "Copying did not work. Select this text instead:"}</p>
      {copied === false && <p dir="auto" className="bg-paper border-line max-h-48 overflow-y-auto rounded-lg border p-3 whitespace-pre-wrap select-text" tabIndex={0}>{handoff.text}</p>}
    </div>
  );
}
