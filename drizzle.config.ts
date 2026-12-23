import { existsSync, mkdirSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig } from "drizzle-kit";
import { parseDatabaseUrl } from "./src/env";

if (existsSync(".env.local")) loadEnvFile(".env.local");

const files = { dialect: "postgresql", schema: "./src/db/schema.ts", out: "./drizzle" } as const;
// Generating a migration needs no database.
const url = process.env["DATABASE_URL"] ? parseDatabaseUrl(process.env["DATABASE_URL"]) : "";
const folder = url.startsWith("pglite:") ? url.slice("pglite:".length) : undefined;
if (folder) mkdirSync(folder, { recursive: true });

export default defineConfig(
  folder
    ? { ...files, driver: "pglite", dbCredentials: { url: folder } }
    : { ...files, dbCredentials: { url } },
);
