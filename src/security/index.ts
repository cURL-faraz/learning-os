/**
 * Page policy. Scripts need the per-request nonce; `wasm-unsafe-eval` and
 * `worker-src` are there for the Python runner (WebAssembly in a worker).
 */
export function contentSecurityPolicy(options: { nonce: string; isDevelopment: boolean }): string {
  const { nonce, isDevelopment } = options;
  const directives = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      "'wasm-unsafe-eval'",
      // React's development build needs eval.
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
    ],
    "worker-src": ["'self'"],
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
 * Policy for the build's own files. A worker obeys the policy its script arrives with, not the
 * page's, and these files are served without passing through the proxy.
 */
export const staticFilePolicy = write({
  "default-src": ["'none'"],
  "script-src": ["'self'", "'wasm-unsafe-eval'"],
  "connect-src": ["'self'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
  "frame-ancestors": ["'none'"],
});

function write(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}
