"use client";

import { useState } from "react";
import { THEME_COOKIE, themes, type Theme } from "./theme";

const labels: Record<Theme, string> = {
  system: "Same as device",
  light: "Light theme",
  dark: "Dark theme",
};

const YEAR = 60 * 60 * 24 * 365;

function apply(theme: Theme) {
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=${YEAR}; samesite=lax`;
  if (theme === "system") delete document.documentElement.dataset["theme"];
  else document.documentElement.dataset["theme"] = theme;
}

export function ThemeChoice({ initial }: { initial: Theme }) {
  const [chosen, setChosen] = useState(initial);
  return (
    <fieldset className="border-line flex rounded-full border">
      <legend className="sr-only">Theme</legend>
      {themes.map((theme) => (
        <label
          key={theme}
          title={labels[theme]}
          className="text-muted hover:text-ink has-checked:bg-line has-checked:text-ink has-focus-visible:outline-focus relative grid size-11 cursor-pointer place-items-center rounded-full transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
        >
          <input
            type="radio"
            name="theme"
            value={theme}
            checked={chosen === theme}
            onChange={() => {
              setChosen(theme);
              apply(theme);
            }}
            className="absolute inset-0 cursor-pointer appearance-none rounded-full outline-none"
          />
          <span className="sr-only">{labels[theme]}</span>
          <ThemeIcon theme={theme} />
        </label>
      ))}
    </fieldset>
  );
}

function ThemeIcon({ theme }: { theme: Theme }) {
  return (
    <svg viewBox="0 0 20 20" className="pointer-events-none size-[1.125rem]" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {theme === "system" && (
          <>
            <circle cx="10" cy="10" r="6.5" />
            <path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
          </>
        )}
        {theme === "light" && (
          <>
            <circle cx="10" cy="10" r="3.4" />
            <path d="M10 1.8v1.7M10 16.5v1.7M1.8 10h1.7M16.5 10h1.7M4.2 4.2l1.2 1.2M14.6 14.6l1.2 1.2M4.2 15.8l1.2-1.2M14.6 5.4l1.2-1.2" />
          </>
        )}
        {theme === "dark" && <path d="M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3z" />}
      </g>
    </svg>
  );
}
