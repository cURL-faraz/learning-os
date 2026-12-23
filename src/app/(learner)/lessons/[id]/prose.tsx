"use client";

import { useEffect, useRef } from "react";

/** HTML from the lesson, made safe on the server. */
export function Prose({ html }: { html: string }) {
  const box = useRef<HTMLDivElement>(null);

  // A wide table or code block scrolls inside itself. Only then is it a stop for the keyboard.
  useEffect(() => {
    const scrollers = [...(box.current?.querySelectorAll<HTMLElement>("[data-scrolls]") ?? [])];
    const observer = new ResizeObserver(() => {
      for (const scroller of scrollers) {
        if (scroller.scrollWidth > scroller.clientWidth) scroller.tabIndex = 0;
        else scroller.removeAttribute("tabindex");
      }
    });
    for (const scroller of scrollers) observer.observe(scroller);
    return () => { observer.disconnect(); };
  }, [html]);

  return <div ref={box} className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
