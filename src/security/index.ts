/**
 * Page policy. Scripts need the per-request nonce. The Python runner does not run under this policy
 * but under `sandboxPolicy`.
 */
export function contentSecurityPolicy(options: { nonce: string; isDevelopment: boolean }): string {
  const { nonce, isDevelopment } = options;
  const directives = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // React's development build needs eval.
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
    ],
    // Without this line script-src decides, and there 'strict-dynamic' lets our scripts start one.
    "worker-src": ["'none'"],
    "style-src": ["'self'", isDevelopment ? "'unsafe-inline'" : `'nonce-${nonce}'`],
    // Style attributes place scenes and boards; they cannot run code.
    "style-src-attr": ["'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...(isDevelopment ? ["ws:"] : [])],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    // Logging in without JavaScript is a form post that GitHub's page answers.
    "form-action": ["'self'", "https://github.com"],
    "frame-ancestors": ["'none'"],
  };
  return write(directives);
}

/**
 * Policy for the build's own files, which are served without passing through the proxy. A page that
 * loads them uses its own policy; by themselves they may do nothing.
 */
export const staticFilePolicy = write({
  "default-src": ["'none'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
  "frame-ancestors": ["'none'"],
});

/**
 * Policy for the frame that runs the learner's Python (ADR 8). `sandbox` gives it an origin of its
 * own, so it has no login session, no storage and no way into the page. With no `connect-src` or
 * `'self'` there is no network either. Its worker comes from a blob, which inherits this policy.
 */
export function sandboxPolicy(scriptHash: string): string {
  return write({
    "default-src": ["'none'"],
    "script-src": [`'sha256-${scriptHash}'`, "blob:", "'wasm-unsafe-eval'"],
    "worker-src": ["blob:"],
    "base-uri": ["'none'"],
    "form-action": ["'none'"],
    "frame-ancestors": ["'self'"],
    sandbox: ["allow-scripts"],
  });
}

function write(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}
