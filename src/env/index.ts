import { z } from "zod";

const isLoopback = (host: string) => /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/.test(host);

const notPostgres =
  "must be a valid postgres:// address, with any special characters in the password percent-encoded";
const notEncrypted = "must use sslmode=verify-full, unless the database is on this machine";

/**
 * Writes a postgres address again, with one value per parameter. The driver then has nothing left to
 * read differently: it also takes the host from `?host=` and lets a repeated parameter's last value win.
 * A remote database always gets sslmode=verify-full. Neon hands out sslmode=require, which the driver
 * treats the same today but will weaken in its next major version.
 */
function normalisePostgres(address: string, refuse: (message: string) => void): string {
  const url = URL.parse(address);
  // The driver re-encodes the whole address when it meets a stray %.
  if (!url || /%(?![\da-f]{2})/i.test(address)) {
    refuse(notPostgres);
    return address;
  }
  const parameters = Object.fromEntries(url.searchParams);
  if (!isLoopback(parameters["host"] ?? url.hostname)) {
    if (!["", "prefer", "require", "verify-ca", "verify-full"].includes(parameters["sslmode"] ?? "")) {
      refuse(notEncrypted);
    }
    parameters["sslmode"] = "verify-full";
    delete parameters["uselibpqcompat"];
  }
  url.search = new URLSearchParams(parameters).toString();
  return url.href;
}

const databaseUrl = z
  .string("is missing")
  .regex(/^(postgres(ql)?:\/\/|pglite:)./, { error: "must start with postgres:// or pglite:", abort: true })
  .transform((address, context) =>
    address.startsWith("pglite:")
      ? address
      : normalisePostgres(address, (message) => {
          context.addIssue({ code: "custom", message });
        }),
  );

const siteUrl = z
  .url({ protocol: /^https?$/, error: "must be the app's address, such as https://example.com", abort: true })
  .refine((address) => new URL(address).pathname === "/", "must not have a path after the site name")
  .refine((address) => {
    const { protocol, hostname } = new URL(address);
    return protocol === "https:" || isLoopback(hostname);
  }, "must start with https://, unless it is local");

const numericId = /^[1-9]\d{0,18}$/;

const schema = z.object({
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: z
    .string("is missing. Make one with: openssl rand -base64 32")
    .min(32, "must be at least 32 characters. Make one with: openssl rand -base64 32"),
  BETTER_AUTH_URL: siteUrl,
  GITHUB_CLIENT_ID: z.string("is missing").min(1, "is empty"),
  GITHUB_CLIENT_SECRET: z.string("is missing").min(1, "is empty"),
  // ADR 4: anything but one plain numeric ID means nobody can log in.
  ALLOWED_GITHUB_ID: z.string().regex(numericId).nullable().catch(null),
});

const hostOf = (address: string) => {
  const url = new URL(address);
  return url.searchParams.get("host") ?? url.hostname;
};

const remoteDatabaseUrl = databaseUrl.refine(
  (address) => !address.startsWith("pglite:") && !isLoopback(hostOf(address)),
  "must be the postgres:// address of the production database, not a local one",
);

/** Stricter than the app itself, which also runs on a laptop and starts without an allowed account. */
const productionSchema = schema.extend({
  DATABASE_URL: remoteDatabaseUrl,
  DATABASE_URL_UNPOOLED: remoteDatabaseUrl.refine(
    (address) => !/^[^.]+-pooler\./.test(hostOf(address)),
    "must be Neon's direct address, without -pooler in the host. Migrations cannot run through the pooler",
  ),
  BETTER_AUTH_URL: siteUrl.refine(
    (address) => !isLoopback(new URL(address).hostname),
    "must be the public address of the site, not a local one",
  ),
  ALLOWED_GITHUB_ID: z
    .string("is missing. It is the numeric id at https://api.github.com/users/<name>")
    .regex(numericId, "must be only the numeric id at https://api.github.com/users/<name>"),
});

/** An empty value counts as not set. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const envSchema = schema
  .extend({
    VAULT_FOLDER: optional(z.string()),
    VAULT_REPOSITORY: optional(z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/name")),
    VAULT_BRANCH: optional(z.string().regex(/^[\w./-]+$/, "must be a branch name")),
    VAULT_READ_TOKEN: optional(z.string().regex(/^\w+$/, "must be one GitHub token")),
    VAULT_WEBHOOK_SECRET: optional(z.string().min(32, "must be at least 32 characters")),
  })
  .transform(({ VAULT_FOLDER, VAULT_REPOSITORY, VAULT_BRANCH, VAULT_READ_TOKEN, VAULT_WEBHOOK_SECRET, ...rest }, ctx) => {
    const missing = (name: string, message: string) => {
      ctx.addIssue({ code: "custom", path: [name], message });
      return z.NEVER;
    };
    if (Boolean(VAULT_FOLDER) === Boolean(VAULT_REPOSITORY)) {
      return missing("VAULT_FOLDER", "set either this or VAULT_REPOSITORY, not both");
    }
    if (VAULT_FOLDER) return { ...rest, vault: { kind: "folder" as const, folder: VAULT_FOLDER } };
    if (!VAULT_REPOSITORY) return z.NEVER;
    if (!VAULT_READ_TOKEN) return missing("VAULT_READ_TOKEN", "is needed to read VAULT_REPOSITORY");
    if (!VAULT_WEBHOOK_SECRET) return missing("VAULT_WEBHOOK_SECRET", "is needed with VAULT_REPOSITORY");
    return {
      ...rest,
      vault: {
        kind: "github" as const,
        repository: VAULT_REPOSITORY,
        branch: VAULT_BRANCH ?? "main",
        token: VAULT_READ_TOKEN,
        webhookSecret: VAULT_WEBHOOK_SECRET,
      },
    };
  });

export type Env = z.infer<typeof envSchema>;
/** Where the vault is read from. */
export type VaultSettings = Env["vault"];

export const isDevelopment = process.env.NODE_ENV === "development";

let env: Env | undefined;

/** For tools that need the database and nothing else, such as migrations. */
export function parseDatabaseUrl(value: string): string {
  const result = databaseUrl.safeParse(value);
  if (result.success) return result.data;
  throw new Error(`DATABASE_URL ${result.error.issues.map(({ message }) => message).join(", ")}`);
}

const describe = ({ issues }: z.ZodError) =>
  issues.map(({ path, message }) => `  ${path.join(".")}: ${message}`).join("\n");

/**
 * For the production build: checks every variable, so that a bad one stops the deployment and is named
 * in its log. Returns the address to migrate through.
 */
export function checkProductionEnv(): { migrationUrl: string } {
  const result = productionSchema.safeParse({
    ...process.env,
    // Neon's integration sets both. Any other Postgres may have a single, direct address.
    DATABASE_URL_UNPOOLED: process.env["DATABASE_URL_UNPOOLED"] ?? process.env["DATABASE_URL"],
  });
  if (!result.success) throw new Error(`The production environment is not valid.\n${describe(result.error)}`);
  return { migrationUrl: result.data.DATABASE_URL_UNPOOLED };
}

/** Parsed on first use, not on import, so the build succeeds without secrets. */
export function getEnv(): Env {
  if (env) return env;
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`Environment is not valid. See .env.example.\n${describe(result.error)}`);
  }
  if (result.data.ALLOWED_GITHUB_ID === null) {
    console.warn("ALLOWED_GITHUB_ID is missing or not a numeric GitHub ID: nobody can log in.");
  }
  env = result.data;
  return env;
}
