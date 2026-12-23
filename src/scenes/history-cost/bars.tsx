import { count, inDigits } from "@/words";
import { mostCalls } from "./history";

interface Props {
  /** Input tokens of each call. */
  sent: readonly number[];
  /** What each call would send with long tool results, if that is more. */
  full: readonly number[] | undefined;
  /** Keeps room for the words about `full`, so that nothing moves under the learner's finger when it comes. */
  canBeShort: boolean;
  /** The number of tokens at the top of the drawing. */
  top: number;
}

const again = "bg-piece-1 border-edge border border-t-0";
const fresh = "bg-focus";
const without = "border-edge border border-dashed";
const columns = "grid grid-cols-20 gap-x-0.5 sm:gap-x-1";

/** One bar for each call, in a place for every call there can be, so that a new one never moves the others. */
export function Bars({ sent, full, canBeShort, top }: Props) {
  const last = sent.at(-1) ?? 0;
  const height = (amount: number) => `${(amount / top) * 100}%`;
  const label = `${count(sent.length, "bar")}, one for each call. Call 1 sends ${count(sent[0] ?? 0, "token")}${sent.length > 1 ? `, call ${sent.length} sends ${inDigits(last)}` : ""}.`;
  return (
    <div>
      <div role="img" aria-label={label}>
        <p className="text-muted border-line border-b border-dashed text-xs tabular-nums">{count(top, "token")}</p>
        <div className={`border-edge h-40 border-b sm:h-44 xl:h-52 ${columns}`}>
          {sent.map((amount, i) => (
            <div key={i} data-call className="relative">
              {full && <div className={`absolute inset-x-0 bottom-0 rounded-t-sm ${without}`} style={{ height: height(full[i] ?? 0) }} />}
              <div
                className={`absolute inset-x-0 bottom-0 overflow-hidden rounded-t-sm transition-[height] duration-200 ease-out ${again}`}
                style={{ height: height(amount) }}
              >
                <div className={fresh} style={{ height: `${100 / (i + 1)}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className={`text-muted text-xs tabular-nums ${columns}`}>
          {Array.from({ length: mostCalls }, (_, i) => (
            <span key={i} className="text-center">
              {i === 0 || (i + 1) % 5 === 0 ? i + 1 : ""}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-2 xl:flex xl:items-baseline xl:justify-between">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <Key look={fresh}>New in this call</Key>
          <Key look={again}>Sent again</Key>
          {canBeShort && (
            <Key look={without} isHidden={!full}>
              With long tool results
            </Key>
          )}
        </ul>
        <p className="mt-2 xl:mt-0">
          Call {sent.length} sends {count(last, "token")}.
        </p>
      </div>
    </div>
  );
}

function Key({ look, isHidden = false, children }: { look: string; isHidden?: boolean; children: string }) {
  return (
    <li className={`flex items-center gap-2 ${isHidden ? "invisible" : ""}`}>
      <span aria-hidden="true" className={`size-3.5 rounded-sm ${look}`} />
      {children}
    </li>
  );
}
