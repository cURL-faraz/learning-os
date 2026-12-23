import localFont from "next/font/local";

// Loaded by pages that show a board, from the app itself, as the content security policy asks.
export const handDrawn = localFont({ src: "./font/excalifont-latin.woff2", fallback: ["cursive"] });
