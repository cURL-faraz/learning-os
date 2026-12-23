import { checkVault, ContentSourceError } from "@/content";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: npm run content:check -- <vault path>");
  process.exit(2);
}
try {
  const { text, errors } = await checkVault(folder);
  process.stdout.write(`${text}\n`);
  process.exitCode = errors ? 1 : 0;
} catch (error) {
  if (!(error instanceof ContentSourceError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
