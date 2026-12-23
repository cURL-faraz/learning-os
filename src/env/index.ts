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

/** Parsed on first use, not on import, so the build succeeds without secrets. */
export function getEnv(): Env {
  if (env) return env;
  const result = envSchema.safeParse(process.env);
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
