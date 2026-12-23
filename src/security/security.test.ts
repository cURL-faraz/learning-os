import { expect, test } from "vitest";
import { contentSecurityPolicy } from "./index";

// What a page and a worker may do under these policies is tested in a browser: e2e/security.spec.ts.

const policy = (isDevelopment: boolean) => contentSecurityPolicy({ nonce: "abc", isDevelopment });

test("only development allows eval, which React needs there", () => {
  expect(policy(true)).toContain("'unsafe-eval'");
  expect(policy(false)).not.toContain("'unsafe-eval'");
});

test("no other site may frame the app", () => {
  expect(policy(false)).toContain("frame-ancestors 'none'");
});
