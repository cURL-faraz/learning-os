// Runs on Vercel before `next build` (see vercel.json). If it fails, the build fails, and the version
// that was live stays live.
import { checkProductionEnv } from "../src/env/index.ts";
import { migrateDatabase } from "./migrate.ts";

async function prepare(): Promise<string> {
  const environment = process.env["VERCEL_ENV"];
  if (!environment) {
    throw new Error(
      "VERCEL_ENV is missing, so this build cannot tell whether it is for production. In the Vercel project, open Environment Variables and select 'Enable access to System Environment Variables'.",
    );
  }
  if (environment !== "production") return `Not a production build (${environment}): no database is touched.`;
  const { migrationUrl } = checkProductionEnv();
  await migrateDatabase(migrationUrl);
  return "The environment is valid and the production database is up to date.";
}

try {
  console.warn(await prepare());
} catch (error) {
  // Only the message: a cause may hold values.
  console.error(`\nDeployment stopped. ${error instanceof Error ? error.message : "Unknown failure"}`);
  console.error("\nTo change a variable: Vercel project > Environment Variables, then redeploy. See docs/deploy.md.");
  process.exitCode = 1;
}
