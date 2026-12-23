// The colours a board file is written with. The app draws the same boards with the tokens of the
// same meaning in src/app/tokens.css; palette.test.ts keeps the two equal.
export const palette = {
  paper: { token: "surface", light: "#ffffff", dark: "#111a2b" },
  ink: { token: "board-ink", light: "#1e1e1e", dark: "#e6ecf5" },
  quiet: { token: "muted", light: "#4c5b74", dark: "#8b98ae" },
  boundary: { token: "boundary", light: "#b3303a", dark: "#f07a7a" },
  loop: { token: "loop", light: "#b45309", dark: "#f2b441" },
  monitor: { token: "monitor", light: "#2459c4", dark: "#6ea3fa" },
  resultSoft: { token: "result-soft", light: "#b2f2bb", dark: "#14532f" },
  agentSoft: { token: "agent-soft", light: "#fcc2d7", dark: "#6b2149" },
  storeSoft: { token: "store-soft", light: "#e9ecef", dark: "#2c3a54" },
} as const;

export type Colour = keyof typeof palette;
export type Theme = "light" | "dark";
