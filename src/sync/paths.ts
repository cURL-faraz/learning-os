/** The two private repositories the app writes to. */
export type Target = "vault" | "exchange";

/**
 * The one place that decides what the app may write (ADR 11): cheat sheets in the vault and `due.json`
 * in the exchange. Everything else is refused, whatever asked for it.
 */
export function mayWrite(target: Target, path: string): boolean {
  if (path.length > 200) return false;
  return target === "vault" ? /^Notes\/Auto\/[a-z\d]+(-[a-z\d]+)*\.md$/.test(path) : path === "due.json";
}
