import { z } from "zod/mini";
import { failure, type Problem } from "./events";

// The lines that the sandbox sends for a trace. As with a run of the tests, the learner's code can
// send lines too, so each one is checked and cut to size, and is only ever shown as text.

/** Above what sandbox/tracer.py records, so that only forged lines are cut here: a part that sets up, then the call. */
const STEPS_LIMIT = 2_000;
const LIST_LIMIT = 60;

const short = z.string().check(z.overwrite((value) => value.slice(0, 300)));
const list = <Item extends z.core.$ZodType>(item: Item) => z.array(item).check(z.maxLength(LIST_LIMIT));
const line = z.int().check(z.positive());
const amount = z.int().check(z.nonnegative());

const variableSchema = z.object({
  name: short,
  value: short,
  /** "inside": it changed in a part that is too long to show. */
  change: z.nullable(z.enum(["new", "changed", "inside"])),
  was: z.nullable(short),
  /** A comprehension's own name, which hides the same name of the function. */
  isInner: z.boolean(),
  /** It belongs to the code outside the function that is running. */
  isOutside: z.boolean(),
});

const stepSchema = z.object({
  what: z.enum(["start", "resume", "line", "return", "end", "yield", "wait", "spent", "close", "error", "again", "arrives", "leaves"]),
  /** The first and the last line of what ran. */
  lines: z.tuple([line, line]),
  /** The function that is running, as Python names it. */
  in: short,
  note: z.nullable(z.enum([
    "defines", "imports", "break", "continue", "true", "false", "round", "over", "caught", "not caught", "fits", "does not fit",
    "pass", "before return", "sentence", "unseen",
  ])),
  /** What `note` defines. */
  name: z.nullable(short),
  /** What a function gives back or hands out, or the error. */
  value: z.nullable(z.string().check(z.overwrite((value) => value.slice(0, 700)))),
  /** The names of what the call gives, at its start. */
  given: list(short),
  /** The names that got the value they already had. */
  kept: list(short),
  variables: list(variableSchema),
  gone: list(short),
  /** How many variables there was no room for. */
  hidden: amount,
  /** The running calls, the latest one last. */
  stack: list(z.object({ call: short, line })),
  /** How many calls stand before those. */
  deeper: amount,
  printed: z.string().check(z.overwrite((value) => value.slice(0, 1_100))),
  /** How many steps right before this one are left out, in a deep recursion. */
  skipped: amount,
  /** It ran before the call: the code outside functions. */
  isSetup: z.boolean(),
});

const eventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("steps"), steps: z.array(stepSchema).check(z.maxLength(STEPS_LIMIT)) }),
  z.object({ kind: z.literal("cut"), steps: amount }),
  z.object({ kind: z.literal("problem"), ...failure }),
  z.object({ kind: z.literal("done") }),
]);

export type Variable = z.infer<typeof variableSchema>;
export type TraceStep = z.infer<typeof stepSchema>;

/** The recorded steps of one run. Each holds what was there at that moment, so they can be walked both ways. */
export interface Trace {
  steps: readonly TraceStep[];
  /** The run went on, but these are all the steps that are recorded. */
  isCut: boolean;
  /** Why there are no steps, if the code or the call could not run. */
  problem: Problem | null;
}

/** Builds a trace from its lines. */
export function collectTrace(): { add: (line: string) => void; readonly isDone: boolean; readonly trace: Trace } {
  const steps: TraceStep[] = [];
  let problem: Problem | null = null;
  let isCut = false;
  let isDone = false;

  return {
    add(text) {
      const event = parse(text);
      if (event?.kind === "steps") steps.push(...event.steps.slice(0, STEPS_LIMIT - steps.length));
      else if (event?.kind === "problem") problem = { message: event.message, line: event.line, detail: event.detail };
      else if (event?.kind === "cut") isCut = true;
      else if (event) isDone = true;
    },
    get isDone() {
      return isDone;
    },
    get trace() {
      const ofCall = steps.filter(({ isSetup }) => !isSetup);
      // An exercise without functions has only the code outside them.
      return { steps: ofCall.length || problem ? ofCall : steps, isCut, problem };
    },
  };
}

function parse(text: string) {
  try {
    return eventSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

const VALUE_LIMIT = 48;
/** Never half a character. */
const cut = (text: string) => (text.length > VALUE_LIMIT ? `${text.slice(0, VALUE_LIMIT).replace(/[\ud800-\udbff\u200d]$/, "")}…` : text);
const and = (words: readonly string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`);

/** How the screen names a function, also one that has no name. */
export function functionName(name: string): string {
  if (name === "<lambda>") return "The lambda";
  if (name === "<genexpr>") return "The generator";
  return name === "" ? "Your code outside functions" : name;
}

export const variableName = ({ name, isInner }: Variable) => (isInner ? `${name} inside the brackets` : name);

const notes: Record<NonNullable<TraceStep["note"]>, string> = {
  defines: "Python now knows this name.",
  imports: "This gets a module ready.",
  break: "The loop ends here.",
  continue: "On to the next round.",
  true: "The condition is true.",
  false: "The condition is false.",
  round: "The next round starts.",
  over: "The loop is over.",
  caught: "The error is caught here.",
  "not caught": "This does not catch the error.",
  fits: "This case fits.",
  "does not fit": "This case does not fit.",
  pass: "pass does nothing.",
  "before return": "Other lines run before the function ends.",
  sentence: "",
  unseen: "This line ran.",
};
/** These say more than the values that changed on the way. */
const verdicts = new Set<TraceStep["note"]>(["true", "false", "caught", "not caught", "fits", "does not fit"]);

/** What a step did, in one or two short sentences. */
export function sayStep(step: TraceStep): string {
  return say(step).replaceAll("….", "…");
}

function say(step: TraceStep): string {
  const who = functionName(step.in);
  const value = cut(step.value ?? "");
  // A message may end with a full stop of its own.
  const error = /[.!?…]$/.test(value) ? value : `${value}.`;
  switch (step.what) {
    case "start": {
      const given = step.variables.filter(({ name, isOutside }) => !isOutside && step.given.includes(name));
      if (!given.length) return `${who} starts.`;
      return given.length > 2
        ? `${who} starts with ${step.given.length} values.`
        : `${who} starts with ${and(given.map((each) => `${each.name} = ${cut(each.value)}`))}.`;
    }
    case "resume":
      return `${who} goes on where it waited.`;
    case "wait":
      return `${who} waits.`;
    case "return":
      return `${who} gives back ${value}.`;
    case "end":
      return step.in.endsWith("__init__") ? `${who} is finished.` : `${who} is finished and gives back None.`;
    case "yield":
      return `${who} hands out ${value}, then waits.`;
    case "spent":
      return `${who} has nothing more to hand out.`;
    case "close":
      return `${who} is not needed any more, so its last lines run.`;
    case "error":
      return step.note === "sentence" ? (step.value ?? "") : `This line stops with ${error}`;
    case "again":
      return step.note === "sentence" ? "This line raises the error again." : `This line raises the error again: ${error}`;
    case "arrives":
      return step.note === "sentence" ? "The error comes back to this line." : `The error comes back to this line: ${error}`;
    case "leaves":
      return `${who} ends with the error.`;
    case "line":
      return sayLine(step);
  }
}

function sayLine({ variables, gone, kept, note, name, printed }: TraceStep): string {
  if (note === "imports") return notes[note];
  if (note === "defines" && name) return `Python now knows ${name}.`;
  const said = [
    verdicts.has(note) && note ? notes[note] : "",
    sayChanges(variables),
    printed ? sayPrinted(printed) : "",
  ].filter((sentence) => sentence !== "");
  if (said.length) return said.slice(0, 2).join(" ");
  // The function's own one, if there is one outside with the same name.
  const still = kept.flatMap((each) => {
    const same = variables.filter((variable) => variable.name === each && !variable.isInner);
    return same.find(({ isOutside }) => !isOutside) ?? same[0] ?? [];
  });
  if (still.length && still.length < 3) return `${and(still.map((each) => `${each.name} is still ${cut(each.value)}`))}.`;
  if (note) return notes[note];
  if (gone.length) return `${and(gone.slice(0, 4))} ${gone.length > 1 ? "are" : "is"} gone.`;
  return "This line ran. Nothing shown here changed.";
}

function sayChanges(variables: readonly Variable[]): string {
  const changes = variables.filter(({ change }) => change !== null);
  const nameOf = (changed: Variable) =>
    changed.isOutside && variables.some(({ name, isOutside }) => !isOutside && name === changed.name)
      ? `${changed.name} outside the function`
      : variableName(changed);
  if (changes.length > 2) return `${and([...changes.slice(0, 3).map(nameOf), ...(changes.length > 3 ? [`${changes.length - 3} more`] : [])])} changed.`;
  return changes.length ? `${and(changes.map((each) => (each.change === "inside" ? `${nameOf(each)} changed in a part that is not shown` : `${nameOf(each)} is now ${cut(each.value)}`)))}.` : "";
}

function sayPrinted(printed: string): string {
  if (!printed.trim()) return printed === "\n" ? "It prints an empty line." : "It prints only empty space.";
  const [first = "", ...more] = printed.trim().split("\n");
  return `It prints “${cut(first)}”${more.length ? " and more" : ""}.`;
}

/** More of what a function gave back or of the error's message, if the sentence had no room for all of it. */
export function longerValue({ what, note, value }: TraceStep): string | null {
  return value !== null && value.length > VALUE_LIMIT && what !== "leaves" && !(what === "error" && note === "sentence") ? value : null;
}
