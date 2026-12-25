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

/** An empty value counts as not set. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const numericId = /^[1-9]\d{0,18}$/;

const isTimeZone = (name: string) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: name }));
  } catch {
    return false;
  }
};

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
  /** Where questions are asked. Its value is private, so nothing but the link to it may show it. */
  ASK_TELEGRAM_CHAT: optional(z.string().regex(/^[a-z]\w{3,31}$/i, "must be the username of one Telegram chat or bot, without @ or https://t.me/")),
  /** Where the author of the quizzes is: their dates are days there. */
  QUIZ_TIME_ZONE: optional(z.string().refine(isTimeZone, "must be the name of a time zone, such as Europe/Paris")).transform((zone) => zone ?? "UTC"),
  /** Turns on the pages under /examples, which show synthetic content to the browser tests. */
  SHOW_EXAMPLES: optional(z.enum(["yes", "no"], "must be yes or no")).transform((value) => value === "yes"),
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

const vaultSchema = z
  .object({
    VAULT_FOLDER: optional(z.string()),
    VAULT_REPOSITORY: optional(z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/name")),
    VAULT_BRANCH: optional(z.string().regex(/^[\w./-]+$/, "must be a branch name")),
    VAULT_READ_TOKEN: optional(z.string().regex(/^\w+$/, "must be one GitHub token")),
    VAULT_WEBHOOK_SECRET: optional(z.string().min(32, "must be at least 32 characters")),
  })
  .transform(({ VAULT_FOLDER, VAULT_REPOSITORY, VAULT_BRANCH, VAULT_READ_TOKEN, VAULT_WEBHOOK_SECRET }, ctx) => {
    const refuse = (name: string, message: string) => {
      ctx.addIssue({ code: "custom", path: [name], message });
      return z.NEVER;
    };
    if (VAULT_FOLDER && VAULT_REPOSITORY) {
      return refuse("VAULT_FOLDER", "is set together with VAULT_REPOSITORY. Remove one of the two");
    }
    if (VAULT_FOLDER) return { kind: "folder" as const, folder: VAULT_FOLDER };
    if (!VAULT_REPOSITORY) {
      if (!VAULT_READ_TOKEN && !VAULT_WEBHOOK_SECRET) return null;
      return refuse("VAULT_REPOSITORY", "is missing, but the token or secret that belongs to it is set");
    }
    if (!VAULT_READ_TOKEN) return refuse("VAULT_READ_TOKEN", "is missing. VAULT_REPOSITORY cannot be read without it");
    if (!VAULT_WEBHOOK_SECRET) {
      return refuse("VAULT_WEBHOOK_SECRET", "is missing. VAULT_REPOSITORY needs it. Make one with: openssl rand -hex 32");
    }
    return {
      kind: "github" as const,
      repository: VAULT_REPOSITORY,
      branch: VAULT_BRANCH ?? "main",
      token: VAULT_READ_TOKEN,
      webhookSecret: VAULT_WEBHOOK_SECRET,
    };
  });

const syncSchema = z
  .object({
    VAULT_REPOSITORY: optional(z.string()),
    NOTES_WRITE_TOKEN: optional(z.string().regex(/^\w+$/, "must be one GitHub token")),
    EXCHANGE_REPOSITORY: optional(z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/name")),
  })
  .transform(({ VAULT_REPOSITORY, NOTES_WRITE_TOKEN, EXCHANGE_REPOSITORY }, ctx) => {
    const refuse = (name: string, message: string) => {
      ctx.addIssue({ code: "custom", path: [name], message });
      return z.NEVER;
    };
    if (!NOTES_WRITE_TOKEN) {
      return EXCHANGE_REPOSITORY ? refuse("NOTES_WRITE_TOKEN", "is missing. EXCHANGE_REPOSITORY cannot be used without it") : null;
    }
    // The exchange needs one as well: its webhook is signed with the vault's secret.
    if (!VAULT_REPOSITORY) {
      return refuse("NOTES_WRITE_TOKEN", "needs a vault on GitHub (VAULT_REPOSITORY). On a laptop with VAULT_FOLDER, leave it and EXCHANGE_REPOSITORY out");
    }
    if (EXCHANGE_REPOSITORY?.toLowerCase() === VAULT_REPOSITORY.toLowerCase()) {
      return refuse("EXCHANGE_REPOSITORY", "must be another repository than VAULT_REPOSITORY");
    }
    return { token: NOTES_WRITE_TOKEN, exchange: EXCHANGE_REPOSITORY ?? null };
  });

/** Where the vault is read from. */
export type VaultSettings = NonNullable<z.infer<typeof vaultSchema>>;
/** `vault` is null until one is connected; everything else works without it. */
export type Env = z.infer<typeof schema> & {
  vault: VaultSettings | null;
  /** For writing notes to the vault and for the exchange (ADR 11). Null: the app does neither. */
  sync: z.infer<typeof syncSchema>;
};

/** Parses the variables of `base` and of the vault, and names every bad one in a single error. */
function parse<T>(base: z.ZodType<T>, values: NodeJS.ProcessEnv, failure: string) {
  const settings = base.safeParse(values);
  const vault = vaultSchema.safeParse(values);
  const sync = syncSchema.safeParse(values);
  if (settings.success && vault.success && sync.success) return { ...settings.data, vault: vault.data, sync: sync.data };
  const issues = [...(settings.error?.issues ?? []), ...(vault.error?.issues ?? []), ...(sync.error?.issues ?? [])];
  throw new Error(`${failure}\n${issues.map(({ path, message }) => `  ${path.join(".")}: ${message}`).join("\n")}`);
}

export const isDevelopment = process.env.NODE_ENV === "development";

let env: Env | undefined;

/** For tools that need the database and nothing else, such as migrations. */
export function parseDatabaseUrl(value: string): string {
  const result = databaseUrl.safeParse(value);
  if (result.success) return result.data;
  throw new Error(`DATABASE_URL ${result.error.issues.map(({ message }) => message).join(", ")}`);
}

/**
 * For the production build: checks every variable, so that a bad one stops the deployment and is named
 * in its log. Returns the address to migrate through.
 */
export function checkProductionEnv(): { migrationUrl: string } {
  const values = {
    ...process.env,
    // Neon's integration sets both. Any other Postgres may have a single, direct address.
    DATABASE_URL_UNPOOLED: process.env["DATABASE_URL_UNPOOLED"] ?? process.env["DATABASE_URL"],
  };
  const { DATABASE_URL_UNPOOLED } = parse(productionSchema, values, "The production environment is not valid.");
  return { migrationUrl: DATABASE_URL_UNPOOLED };
}

/** Parsed on first use, not on import, so the build succeeds without secrets. */
export function getEnv(): Env {
  if (env) return env;
  const parsed = parse(schema, process.env, "Environment is not valid. See .env.example.");
  if (parsed.ALLOWED_GITHUB_ID === null) {
    console.warn("ALLOWED_GITHUB_ID is missing or not a numeric GitHub ID: nobody can log in.");
  }
  env = parsed;
  return env;
}
