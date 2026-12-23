import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Entry {
  /** Path from the repository root. */
  file: string;
  kind: "screen" | "api" | "actions";
  /** Address with every dynamic part filled in; layouts share their page's address. */
  url: string;
}

// Everything Next may call to answer a request. Loading, error and not-found files hold no data.
const screens =
  /^(page|layout|template|default|sitemap|robots|manifest|icon\d*|apple-icon\d*|opengraph-image\d*|twitter-image\d*)\.[jt]sx?$/;
const api = /^route\.[jt]sx?$/;

/** Finds pages, layouts, API routes and server actions on disk, so a new one cannot be missed. */
export function discoverEntries(root: string): Entry[] {
  return globSync("**/*.{ts,tsx,js,jsx}", { cwd: root })
    .map((relative) => path.join(root, relative))
    .sort()
    .flatMap((file): Entry[] => {
      const name = path.basename(file);
      const url = addressOf(file);
      if (/^["']use server["']/m.test(readFileSync(file, "utf8"))) return [{ file, kind: "actions", url }];
      if (screens.test(name)) return [{ file, kind: "screen", url }];
      if (api.test(name)) return [{ file, kind: "api", url }];
      return [];
    });
}

function addressOf(file: string): string {
  const inApp = path.dirname(file).split(path.sep);
  const parts = inApp
    .slice(inApp.indexOf("app") + 1)
    .filter((part) => !/^(\(.*\)|@.*)$/.test(part))
    .map((part) => (part.startsWith("[") ? "x" : part));
  return `/${parts.join("/")}`;
}

/** Folders Next would also serve from, but `discoverEntries("src")` does not understand. */
export function uncheckedFolders(root: string): string[] {
  return ["app", "pages", "src/pages"].filter((folder) => existsSync(path.join(root, folder)));
}

/**
 * What an anonymous visitor may reach, by file and export name.
 * Adding a name here is a decision to make something public.
 */
export const publicExports: Record<string, string[]> = {
  "src/app/layout.tsx": ["default"],
  "src/app/login/page.tsx": ["default"],
  "src/app/login/refused/page.tsx": ["default"],
  "src/app/api/auth/callback/github/route.ts": ["GET"],
  // GitHub calls this one; it checks the webhook signature instead of a login.
  "src/app/api/content/webhook/route.ts": ["POST"],
  "src/auth/actions.ts": ["logIn", "logOut"],
};
