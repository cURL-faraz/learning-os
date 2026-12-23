import { ContentSourceError, getContentStatus } from "@/content";
import { refreshVault } from "./actions";

/** Says when the vault was last read and what is wrong with it, and reads it again on request. */
export async function VaultStatus() {
  const { summary, problems } = await describe();
  return (
    <section aria-labelledby="vault-status" className="border-line mt-16 border-t pt-6">
      <h2 id="vault-status" className="font-semibold">
        Vault
      </h2>
      <p className="text-muted mt-2 max-w-[60ch] break-words">{summary}</p>
      {problems.length > 0 && (
        <ul className="mt-4 grid gap-3">
          {problems.map(({ file, line, message, fix }) => (
            <li key={`${file}:${line} ${message}`} className="max-w-[60ch] break-words">
              <span className="font-mono text-sm">
                {file}:{line}
              </span>
              <br />
              {message} <span className="text-muted">{fix}</span>
            </li>
          ))}
        </ul>
      )}
      <form action={refreshVault} className="mt-4">
        <button type="submit" className="text-muted hover:text-ink min-h-11 cursor-pointer underline">
          Refresh vault
        </button>
      </form>
    </section>
  );
}

async function describe() {
  try {
    const { refreshedAt, failure, problems } = await getContentStatus();
    const time = `${refreshedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    const summary = failure ? `${failure} You see the content from ${time}.` : `Last read ${time}.`;
    return { summary, problems };
  } catch (error) {
    if (!(error instanceof ContentSourceError)) throw error;
    return { summary: error.message, problems: [] };
  }
}
