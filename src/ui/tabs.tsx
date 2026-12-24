"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface Tab<Id extends string> {
  id: Id;
  name: string;
  content: ReactNode;
}

interface Props<Id extends string> {
  label: string;
  tabs: readonly Tab<Id>[];
  selected: Id;
  onSelect: (id: Id) => void;
  /** Between the tabs and the open panel. */
  children?: ReactNode;
  /** For every panel, such as how high it may get. */
  panelClass?: string;
}

/**
 * Tabs by the ARIA pattern, opened by hand: the arrow keys only move along them, and Enter, Space or a
 * click opens one. So a tab whose opening counts for something is not opened by walking past it.
 * All panels stay mounted, so nothing in them is lost by switching.
 */
export function Tabs<Id extends string>({ label, tabs, selected, onSelect, children, panelClass = "" }: Props<Id>) {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  /** Where the focus is while it is on the tabs. Tab leaves from there, and comes back to the open one. */
  const [focused, setFocused] = useState<Id | null>(null);

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const at = tabs.findIndex(({ id }) => id === (focused ?? selected));
    const targets: Partial<Record<string, number>> = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[(target + tabs.length) % tabs.length]?.focus();
  }

  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        onBlur={({ currentTarget, relatedTarget }) => { if (!currentTarget.contains(relatedTarget)) setFocused(null); }}
        className="border-line flex flex-wrap gap-x-2 border-b sm:gap-x-4"
      >
        {tabs.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${base}-${id}-tab`}
            aria-selected={id === selected}
            aria-controls={`${base}-${id}`}
            tabIndex={id === (focused ?? selected) ? 0 : -1}
            onFocus={() => { setFocused(id); }}
            onClick={() => { onSelect(id); }}
            className="text-muted hover:text-ink aria-selected:border-focus aria-selected:text-ink -mb-px min-h-12 min-w-11 cursor-pointer border-b-2 border-transparent text-sm font-medium transition-colors focus-visible:-outline-offset-2 sm:text-[0.9375rem]"
          >
            {name}
          </button>
        ))}
      </div>
      {children}
      {tabs.map(({ id, content }) => (
        <div
          key={id}
          role="tabpanel"
          id={`${base}-${id}`}
          aria-labelledby={`${base}-${id}-tab`}
          tabIndex={0}
          hidden={id !== selected}
          className={`pt-5 focus-visible:-outline-offset-2 ${panelClass}`}
        >
          {content}
        </div>
      ))}
    </>
  );
}
