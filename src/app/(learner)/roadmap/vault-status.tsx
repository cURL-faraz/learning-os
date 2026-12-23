import { ContentSourceError, getContentStatus, type Problem } from "@/content";
import { refreshVault } from "./actions";

const MAX_SHOWN = 100;

/** Says when the vault was last read and what is wrong with it, and reads it again on request. */
export async function VaultStatus() {
  const { summary, problems, canRefresh } = await describe();
  return (
    <section aria-labelledby="vault-status" className="border-line mt-16 border-t pt-6">
      <h2 id="vault-status" className="font-semibold">
        Vault
      </h2>
      <p className="text-muted mt-2 max-w-[60ch] break-words">{summary}</p>
      {problems.length > 0 && (
        <ul className="mt-4 grid gap-3">
          {problems.slice(0, MAX_SHOWN).map(({ severity, file, line, message, fix }, index) => (
            <li key={index} className="max-w-[60ch] break-words">
              <span className="font-semibold">{severity === "error" ? "Error" : "Warning"}</span>{" "}
              <span className="font-mono text-sm">
                {file}:{line}
              </span>
              <br />
              {message} <span className="text-muted">{fix}</span>
            </li>
          ))}
        </ul>
      )}
      {problems.length > MAX_SHOWN && (
        <p className="text-muted mt-4 max-w-[60ch]">
          {problems.length - MAX_SHOWN} more are not shown. Fix these first, or list all with npm run content:check.
        </p>
      )}
      {canRefresh && (
        <form action={refreshVault} className="mt-4">
          <button type="submit" className="text-muted hover:text-ink min-h-11 cursor-pointer underline">
            Refresh vault
          </button>
        </form>
      )}
    </section>
  );
}

async function describe(): Promise<{ summary: string; problems: readonly Problem[]; canRefresh: boolean }> {
  try {
    const status = await getContentStatus();
    if (!status) {
      const summary =
        "No vault connected yet. Add VAULT_REPOSITORY, VAULT_READ_TOKEN and VAULT_WEBHOOK_SECRET to the app's environment variables, then deploy again. docs/deploy.md has the steps.";
      return { summary, problems: [], canRefresh: false };
    }
    const { refreshedAt, failure, problems } = status;
    const time = `${refreshedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    const summary = failure ? `${failure} You see the content from ${time}.` : `Last read ${time}.`;
    return { summary, problems, canRefresh: true };
  } catch (error) {
    if (!(error instanceof ContentSourceError)) throw error;
    return { summary: error.message, problems: [], canRefresh: true };
  }
}
