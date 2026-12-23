/**
 * Stands in for `next/headers` outside a running server:
 *   vi.mock("next/headers", () => import("<path>/tests/support/next-headers"));
 * Cookies live on globalThis so they survive `vi.resetModules()`, as a browser's would a restart.
 */
const shared = globalThis as typeof globalThis & { testCookies?: Map<string, string> };
export const browserCookies = (shared.testCookies ??= new Map<string, string>());

export function cookieHeader(): string {
  return [...browserCookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
}

export function headers(): Promise<Headers> {
  return Promise.resolve(new Headers(browserCookies.size ? { cookie: cookieHeader() } : {}));
}

export function cookies() {
  return Promise.resolve({
    get: (name: string) => {
      const value = browserCookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (options?.maxAge === 0) browserCookies.delete(name);
      else browserCookies.set(name, value);
    },
  });
}
