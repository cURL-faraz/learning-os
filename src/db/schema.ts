import { index, pgTable, text, timestamp, uniqueIndex, boolean } from "drizzle-orm/pg-core";

const moment = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => moment("created_at").notNull().defaultNow();
const updatedAt = () => moment("updated_at").notNull().defaultNow();

// The four login tables. Column keys are the ones Better Auth expects.

export const learner = pgTable("learner", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const loginSession = pgTable(
  "login_session",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: text("learner_id")
      .notNull()
      .references(() => learner.id, { onDelete: "cascade" }),
    expiresAt: moment("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("login_session_learner_id_idx").on(table.userId)],
);

export const loginAccount = pgTable(
  "login_account",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    userId: text("learner_id")
      .notNull()
      .references(() => learner.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: moment("access_token_expires_at"),
    refreshTokenExpiresAt: moment("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("login_account_learner_id_idx").on(table.userId),
    uniqueIndex("login_account_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

export const loginVerification = pgTable(
  "login_verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: moment("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("login_verification_identifier_idx").on(table.identifier)],
);
