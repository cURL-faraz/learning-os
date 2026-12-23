import { ContentSourceError, getContentStatus, type Problem } from "@/content";
import { refreshVault } from "./actions";

const MAX_SHOWN = 100;

/** One line above the roadmap, only when something in the vault needs fixing. */
export async function VaultAlert() {
  const { needsAttention } = await describe();
  if (!needsAttention) return null;
  return (
    <p className="border-loop mb-6 border-l-4 pl-4">
      The vault needs attention.{" "}
      <a href="#vault" className="inline-flex min-h-11 items-center underline underline-offset-4">
        See what to fix
      </a>
    </p>
  );
}

/**
 * Says when the vault was last read and what is wrong with it, and reads it again on request. One
 * small line, unless something needs fixing.
 */
export async function VaultStatus({ timeZone }: { timeZone?: string | undefined }) {
  const { line, detail, problems, canRefresh, needsAttention } = await describe(timeZone);
  return (
    <section id="vault" aria-label="Vault" className="border-line mt-16 border-t pt-2">
      <details open={needsAttention}>
        <summary
          className={`flex min-h-11 w-fit cursor-pointer items-center ${needsAttention ? "font-semibold" : "text-muted hover:text-ink text-sm"}`}
        >
          {line}
        </summary>
        {detail && <p className="text-muted mt-1 max-w-[60ch] break-words">{detail}</p>}
        {problems.length > 0 && (
          <ul className="mt-3 grid gap-3">
            {problems.slice(0, MAX_SHOWN).map(({ severity, file, line: at, message, fix }, index) => (
              <li key={index} className="max-w-[60ch] break-words">
                <span className="font-semibold">{severity === "error" ? "Error" : "Warning"}</span>{" "}
                <span className="font-mono text-sm">
                  {file}:{at}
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
          <form action={refreshVault} className="mt-2">
            <button type="submit" className="text-muted hover:text-ink min-h-11 cursor-pointer underline underline-offset-4">
              Refresh vault
            </button>
          </form>
        )}
      </details>
    </section>
  );
}

interface Description {
  line: string;
  detail?: string;
  problems: readonly Problem[];
  canRefresh: boolean;
  needsAttention: boolean;
}

async function describe(timeZone?: string): Promise<Description> {
  try {
    const status = await getContentStatus();
    if (!status) {
      return {
        line: "No vault connected yet",
        detail:
          "Add VAULT_REPOSITORY, VAULT_READ_TOKEN and VAULT_WEBHOOK_SECRET to the app's environment variables, then deploy again. docs/deploy.md has the steps.",
        problems: [],
        canRefresh: false,
        needsAttention: true,
      };
    }
    const { refreshedAt, failure, problems } = status;
    const time = format(refreshedAt, timeZone);
    const errors = problems.filter(({ severity }) => severity === "error");
    const warnings = problems.length - errors.length;
    const found = [
      ...(errors.length ? [count(errors.length, "error")] : []),
      ...(warnings ? [count(warnings, "warning")] : []),
    ];
    if (failure) {
      return {
        line: "The vault could not be read again",
        detail: `${failure} You see the content from ${time}.`,
        problems,
        canRefresh: true,
        needsAttention: true,
      };
    }
    return {
      line: [`Vault last read ${time}`, ...found].join(", "),
      // Errors come first: they are what keeps something from showing.
      problems: problems.toSorted((a, b) => Number(b.severity === "error") - Number(a.severity === "error")),
      canRefresh: true,
      needsAttention: errors.length > 0,
    };
  } catch (error) {
    if (!(error instanceof ContentSourceError)) throw error;
    return {
      line: "The vault could not be read",
      detail: error.message,
      problems: [],
      canRefresh: true,
      needsAttention: true,
    };
  }
}

/** In the learner's own time, or UTC and saying so. */
function format(moment: Date, timeZone?: string): string {
  const options = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } as const;
  try {
    if (timeZone) return moment.toLocaleString("en-GB", { ...options, timeZone });
  } catch {
    // Not a time zone this server knows.
  }
  return `${moment.toLocaleString("en-GB", { ...options, timeZone: "UTC" })} UTC`;
}

const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;
