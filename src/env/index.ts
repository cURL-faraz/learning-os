import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().regex(/^(postgres(ql)?:\/\/|pglite:)./, "must start with postgres:// or pglite:"),
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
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

let env: Env | undefined;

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
