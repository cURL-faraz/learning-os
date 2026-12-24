"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { NoteText } from "@/notes";
import { hasWord, markWords, prepare, showWords, wordsOf, type Piece } from "@/search";
import { count } from "@/words";

interface Sheet {
  /** Its page. */
  href: string;
  title: string;
  tally: string;
  texts: NoteText[];
  /** From Obsidian, and not about one lesson. */
  isFile?: boolean;
}

/** Shown for one lesson. The cheat sheet itself has the rest. */
const mostShown = 3;

const start = "#q=";
/** The search in the address. It stands after the #, which a browser never sends to the server. */
function readSearch() {
  const { hash } = window.location;
  try {
    return hash.startsWith(start) ? decodeURIComponent(hash.slice(start.length)) : "";
  } catch {
    return "";
  }
}
function listen(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => { window.removeEventListener("hashchange", listener); };
}

/** All cheat sheets and own files, and a search over everything in them. */
export function NotesList({ sheets }: { sheets: Sheet[] }) {
  // In the address, so that Back from a cheat sheet finds the search as it was.
  const saved = useSyncExternalStore(listen, readSearch, () => "");
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => listen(() => { setTyped(null); }), []);
  const query = typed ?? saved;
  const words = wordsOf(useDeferredValue(query));
  const ready = useMemo(
    () => sheets.map(({ title, texts, ...sheet }) => ({ ...sheet, title: prepare(title), texts: texts.map((entry) => ({ ...entry, ready: prepare(entry.text) })) })),
    [sheets],
  );
  const search = (next: string) => {
    setTyped(next);
    window.history.replaceState(null, "", next.trim() ? start + encodeURIComponent(next) : window.location.pathname);
  };

  const found = ready.flatMap((sheet) => {
    // Every word has to be somewhere in it. A text with more of them comes first.
    if (!words.every((word) => hasWord(sheet.title, word) || sheet.texts.some(({ ready }) => hasWord(ready, word)))) return [];
    const hits = words.length
      ? sheet.texts
          .map((entry) => ({ ...entry, has: words.filter((word) => hasWord(entry.ready, word)).length }))
          .filter(({ has }) => has > 0)
          .sort((a, b) => b.has - a.has)
      : [];
    return [{ ...sheet, hits }];
  });

  return (
    <>
      <label className="mt-8 grid gap-2">
        <span className="font-medium">Search your notes</span>
        <input
          type="search"
          dir="auto"
          value={query}
          onChange={({ target }) => { search(target.value); }}
          autoComplete="off"
          className="bg-surface border-edge min-h-12 w-full rounded-lg border px-3"
        />
      </label>
      <p role="status" className="text-muted mt-3 min-h-6">
        {words.length > 0 && (found.length ? `Found in ${count(found.length, sheets.some(({ isFile }) => isFile) ? "note" : "lesson")}.` : "Nothing found. Try fewer words.")}
      </p>
      <ul className="divide-line mt-3 divide-y">
        {found.map(({ href, title, tally, hits }) => (
          <li key={href} className="py-4 wrap-anywhere">
            <Link href={href} dir="auto" className="hover:text-focus block min-h-11 py-2 text-lg leading-snug font-semibold underline underline-offset-4 transition-colors">
              <Pieces pieces={markWords(title, words)} />
            </Link>
            {!words.length && tally && <p className="text-muted">{tally}</p>}
            {hits.length > 0 && (
              <ul className="mt-1 grid grid-cols-1 gap-1">
                {hits.slice(0, mostShown).map(({ id, part, ready }, index) => (
                  <li key={index}>
                    <Link href={`${href}#${id}`} className="hover:bg-surface -mx-3 block min-h-11 rounded-lg px-3 py-2 transition-colors">
                      <span className="text-muted block text-sm">{part}</span>
                      <span dir="auto" className="block"><Pieces pieces={showWords(ready, words)} /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {hits.length > mostShown && <p className="text-muted mt-1 text-sm">And {hits.length - mostShown} more on this page.</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

const Pieces = ({ pieces }: { pieces: readonly Piece[] }) =>
  pieces.map(({ text, isMatch }, index) => (isMatch ? <mark key={index} className="bg-key-idea-soft text-ink rounded-xs">{text}</mark> : text));
