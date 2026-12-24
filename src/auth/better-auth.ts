import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { and, eq } from "drizzle-orm";
import { getDb, learner, loginAccount, loginSession, type Db } from "@/db";
import { getEnv, type Env } from "@/env";

const DAY = 60 * 60 * 24;

function refuse(): never {
  throw new APIError("FORBIDDEN", {
    code: "not_the_learner",
    message: "Only the learner can log in.",
  });
}

function isAllowed(account: { providerId: string; accountId: string }): boolean {
  const allowed = getEnv().ALLOWED_GITHUB_ID;
  return allowed !== null && account.providerId === "github" && account.accountId === allowed;
}

/** The learner, for work that no login session starts, such as GitHub's webhook. Null before the first login. */
export async function findLearnerId(): Promise<string | null> {
  const allowed = getEnv().ALLOWED_GITHUB_ID;
  if (allowed === null) return null;
  const db = await getDb();
  const [found] = await db
    .select({ id: loginAccount.userId })
    .from(loginAccount)
    .where(and(eq(loginAccount.providerId, "github"), eq(loginAccount.accountId, allowed)));
  return found?.id ?? null;
}

/** ADR 4: does this row belong to the one allowed GitHub account, right now? */
export async function ownsAllowedAccount(learnerId: string): Promise<boolean> {
  const allowed = getEnv().ALLOWED_GITHUB_ID;
  if (allowed === null) return false;
  const db = await getDb();
  const found = await db
    .select({ id: loginAccount.id })
    .from(loginAccount)
    .where(
      and(
        eq(loginAccount.userId, learnerId),
        eq(loginAccount.providerId, "github"),
        eq(loginAccount.accountId, allowed),
      ),
    )
    .limit(1);
  return found.length > 0;
}

function configure(db: Db, env: Env) {
  return betterAuth({
    appName: "Learning OS",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    telemetry: { enabled: false },
    advanced: {
      cookiePrefix: "learning-os",
      // The check insists on a verification table, which nothing writes to (see storeStateStrategy).
      // The login tests cover the tables that are used.
      database: { validateSchema: false },
    },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: learner,
        session: loginSession,
        account: loginAccount,
      },
      // A refused account must also undo the learner row written just before it.
      transaction: true,
    }),
    socialProviders: {
      github: {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        // Without this, GitHub silently reuses a wrong account and the learner is stuck.
        prompt: "select_account",
      },
    },
    account: {
      // Anyone may start a login, so a started login must not cost a database row. The cookie is
      // encrypted, lives ten minutes and holds the state and the PKCE verifier. The server keeps no
      // memory of it; what stops a copied cookie from being used again is GitHub's one-time code.
      storeStateStrategy: "cookie",
      accountLinking: { enabled: false },
      updateAccountOnSignIn: false,
    },
    session: { expiresIn: 30 * DAY, disableSessionRefresh: true },
    onAPIError: { errorURL: "/login/refused" },
    databaseHooks: {
      account: {
        create: {
          before: (account) => {
            if (!isAllowed(account)) refuse();
            // The app never calls GitHub for the learner, so keep no tokens.
            return Promise.resolve({
              data: { ...account, accessToken: null, refreshToken: null, idToken: null },
            });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            if (!(await ownsAllowedAccount(session.userId))) refuse();
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof configure> | undefined;

export async function getAuth() {
  return (auth ??= configure(await getDb(), getEnv()));
}
