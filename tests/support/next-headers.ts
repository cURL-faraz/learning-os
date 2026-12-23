/**
 * Stands in for `next/headers` outside a running server:
 *   vi.mock("next/headers", () => import("<path>/tests/support/next-headers"));
 * Cookies live on globalThis so they survive `vi.resetModules()`, as a browser's would a restart.
 */
interface CookieOptions {
  maxAge?: number;
  httpOnly?: boolean;
  sameSite?: string;
}
const shared = globalThis as typeof globalThis & {
  testCookies?: Map<string, string>;
  testCookieOptions?: Map<string, CookieOptions>;
};
export const browserCookies = (shared.testCookies ??= new Map<string, string>());
/** What the server last asked of each cookie it set. */
export const cookieOptions = (shared.testCookieOptions ??= new Map<string, CookieOptions>());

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
    set: (name: string, value: string, options: CookieOptions = {}) => {
      cookieOptions.set(name, options);
      if (options.maxAge === 0) browserCookies.delete(name);
      else browserCookies.set(name, value);
    },
  });
}
