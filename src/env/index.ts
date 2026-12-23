import { z } from "zod";

const isLoopback = (host: string) => /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/.test(host);

/** Reads the address as the pg driver does: `?host=` wins over the host, and a repeated parameter's last value counts. */
function isLocalOrVerified(address: string): boolean {
  if (address.startsWith("pglite:")) return true;
  const url = URL.parse(address);
  if (!url) return false;
  const { host, sslmode } = Object.fromEntries(url.searchParams);
  return isLoopback(host ?? url.hostname) || sslmode === "verify-full";
}

const databaseUrl = z
  .string()
  .regex(/^(postgres(ql)?:\/\/|pglite:)./, { error: "must start with postgres:// or pglite:", abort: true })
  .refine(isLocalOrVerified, "must be a valid postgres:// address ending in ?sslmode=verify-full, unless it is local");

const schema = z.object({
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
  BETTER_AUTH_URL: z
    .url({ protocol: /^https?$/, abort: true })
    .refine((address) => {
      const { protocol, hostname } = new URL(address);
      return protocol === "https:" || isLoopback(hostname);
    }, "must start with https://, unless it is local"),
  GITHUB_CLIENT_ID: z.string().min(1),
  GITHUB_CLIENT_SECRET: z.string().min(1),
  // ADR 4: anything but one plain numeric ID means nobody can log in.
  ALLOWED_GITHUB_ID: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .nullable()
    .catch(null),
});

export type Env = z.infer<typeof schema>;

export const isDevelopment = process.env.NODE_ENV === "development";

/** Turns on the pages under /examples, which show synthetic content to the browser tests. */
export const showExamples = () => process.env["SHOW_EXAMPLES"] === "yes";

let env: Env | undefined;

/** For tools that need the database and nothing else, such as migrations. */
export function parseDatabaseUrl(value: string): string {
  const result = databaseUrl.safeParse(value);
  if (result.success) return result.data;
  throw new Error(`DATABASE_URL ${result.error.issues.map(({ message }) => message).join(", ")}`);
}

/** Parsed on first use, not on import, so the build succeeds without secrets. */
export function getEnv(): Env {
  if (env) return env;
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Environment is not valid. See .env.example.\n${problems.join("\n")}`);
  }
  if (result.data.ALLOWED_GITHUB_ID === null) {
    console.warn("ALLOWED_GITHUB_ID is missing or not a numeric GitHub ID: nobody can log in.");
  }
  env = result.data;
  return env;
}
