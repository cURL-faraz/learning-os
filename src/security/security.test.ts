import { expect, test } from "vitest";
import { contentSecurityPolicy } from "./index";

const policy = (isDevelopment: boolean) => {
  const text = contentSecurityPolicy({ nonce: "abc", isDevelopment });
  return new Map(text.split("; ").map((part) => [part.split(" ")[0], part.split(" ").slice(1)]));
};

test("production allows nonced scripts and a WebAssembly worker, and no eval or inline script", () => {
  const production = policy(false);
  expect(production.get("script-src")).toEqual(
    expect.arrayContaining(["'nonce-abc'", "'wasm-unsafe-eval'"]),
  );
  expect(production.get("script-src")).not.toContain("'unsafe-eval'");
  expect(production.get("script-src")).not.toContain("'unsafe-inline'");
  expect(production.get("worker-src")).toEqual(["'self'"]);
  expect(production.get("frame-ancestors")).toEqual(["'none'"]);
});

test("development also allows eval, which React needs there", () => {
  expect(policy(true).get("script-src")).toContain("'unsafe-eval'");
});
