import { parseDocument, visit, type Alias } from "yaml";
import { z } from "zod";
import { missingCharacters } from "./measure";

/** What is wrong with a board, where, and what to do about it. */
export interface Problem {
  element: string;
  message: string;
  fix: string;
}

export const textSizes = [16, 20, 28] as const;
const colourFix =
  "Remove it; the kind decides the colour. Shapes: input, result, agent, model, store. Frames: system, loop, monitoring.";

/** Zod speaks through one string, so a message and its fix travel together. */
const say = (message: string, fix: string) => `${message}\n${fix}`;

/** A block of settings. Zod's own words never reach the author. */
function blockOf<Settings extends z.ZodRawShape>(settings: Settings) {
  return z.strictObject(settings, {
    error: (issue) => {
      if (issue.code === "invalid_type") {
        const [first = "title"] = Object.keys(settings);
        return say("is not a block of settings.", `Write its settings by name, such as "${first}: ...".`);
      }
      const keys = issue.keys.map((key) => `"${key}"`).join(", ");
      return issue.keys.some((key) => /colou?r|fill|stroke|tone/i.test(key))
        ? say(`sets a colour by hand (${keys}).`, colourFix)
        : say(`has an unknown setting: ${keys}.`, `Use only: ${Object.keys(settings).join(", ")}.`);
    },
  });
}

/** A list, with one clear message for anything else. The items are only looked at once it is a list. */
function listOf<Item extends z.ZodType>(item: Item, name: string, fix: string, most?: { count: number; error: string }) {
  const missing = say(`has no ${name}.`, fix);
  return z
    .custom<unknown[]>(Array.isArray, {
      error: ({ input }) => (input === undefined || input === "" ? missing : say(`has ${name} that are not a list.`, fix)),
      abort: true,
    })
    .pipe(z.array(item).min(1, missing).max(most?.count ?? Infinity, most?.error));
}

/** A setting that is a number. Every value arrives as text. */
function wholeNumber(name: string, most: number) {
  const error = say(`has a "${name}" that is not a whole number from 1 to ${most}.`, "Correct the number.");
  return z.string(error).regex(/^\d{1,3}$/, { error, abort: true }).transform(Number).pipe(z.int().min(1, error).max(most, error));
}

const id = z.string(say("has no id.", "Add an id, such as \"id: my-board\".")).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, say("has an id that is not simple.", "Use small letters, digits and dashes."));
const textOr = (error: string) =>
  z
    .string(error)
    .trim()
    .min(1, say("has an empty text.", "Write the text or remove the setting."))
    .superRefine((value, context) => {
      const missing = missingCharacters(value);
      if (missing.length) {
        context.addIssue({
          code: "custom",
          message: say(
            `uses ${missing.map((character) => `"${character}"`).join(", ")}, which the hand-drawn font does not have.`,
            "Write it with Latin letters and common signs. The visible space ␣ is allowed.",
          ),
        });
      }
    });
const text = textOr(say("has a missing or unreadable text.", "Write a title, or put text with special signs in quotes."));
const names = (name: string) => listOf(z.string(say(`has ${name} that are not ids.`, "Name one id per entry.")), name, "Write the ids as a list, such as [first, second].");
const tooManyTiles = { count: 6, error: say("has more than six tiles.", "Show fewer; a few are enough to see the pattern.") };

const kinds = ["box", "input", "result", "agent", "model", "decision", "store"] as const;
const shape = blockOf({
  kind: z.enum(kinds, say("has an unknown kind.", `Use one of: ${kinds.join(", ")}, note.`)).default("box"),
  title: text,
  bullets: listOf(text, "bullets", "Write them as a list, such as [one thing, another], or remove the setting.", {
    count: 3,
    error: say("has more than three bullets.", "Keep the three that matter, or split the shape in two."),
  }).default([]),
  /** Small boxes in a row, such as the tokens of a sentence. */
  tiles: listOf(text, "tiles", "Write them as a list, such as [one, two], or remove the setting.", tooManyTiles).optional(),
  /** Short columns of dots: a list of numbers whose values do not matter. */
  dots: wholeNumber("dots", 6).optional(),
  /** Which tile or column to draw bold, counted from 1, to follow one example across a board. */
  follow: wholeNumber("follow", 6).optional(),
});
const note = blockOf({
  kind: z.literal("note"),
  text,
  size: z
    .enum(["16", "20", "28"], say("has a text size other than 16, 20 or 28.", "Use 16 for notes, 20 to stress one."))
    .transform(Number)
    .default(16),
});

const frameKinds = ["system", "loop", "monitoring"] as const;
const schema = blockOf({
  id,
  title: text,
  goal: text,
  source: text.optional(),
  grid: listOf(
    z.string(say("has a row that is not text.", "Write one line per row, such as \"- question agent\".")),
    "rows",
    "Write one line per row that starts with a dash, such as \"- question agent\".",
  ),
  shapes: z.record(
    z.string(),
    z.unknown().transform((value, context) => {
      const isNote = typeof value === "object" && value !== null && "kind" in value && value.kind === "note";
      const result = isNote ? note.safeParse(value) : shape.safeParse(value);
      if (result.success) return result.data;
      for (const issue of result.error.issues) context.addIssue({ code: "custom", path: issue.path, message: issue.message });
      return z.NEVER;
    }),
    say("has no shapes, or they are not a block of settings.", "Write each shape under its id, with a title."),
  ),
  frames: listOf(
      blockOf({
        id,
        kind: z.enum(frameKinds, say("has an unknown kind.", `Use one of: ${frameKinds.join(", ")}.`)),
        title: text,
        around: names("shapes around it"),
      }),
      "frames",
      "Write each one after a dash, or remove the setting.",
    )
    .default([]),
  arrows: listOf(
      blockOf({
        /** Only needed when a stage should show the arrow later than its two ends. */
        id: id.optional(),
        from: z.string(say("does not say where it starts.", "Add \"from\" with the id of a shape.")),
        to: z.string(say("does not say where it ends.", "Add \"to\" with the id of a shape.")),
        label: textOr(say("has no label.", "Say in one to four words what moves or happens.")),
      }),
      "arrows",
      "Write each one after a dash, or remove the setting.",
      { count: 16, error: say("has more than 16 arrows.", "Keep one idea per board and make a second board for the rest.") },
    )
    .default([]),
  stages: listOf(
    blockOf({ title: text, text, show: names("shapes to show") }),
    "stages",
    "Add at least one, with a title, a text and what it shows.",
  ),
});

type Raw = z.infer<typeof schema>;
export type Shape = Raw["shapes"][string] & { id: string; stage: number; cells: Cells };
export type Frame = Raw["frames"][number] & { stage: number };
export type Arrow = Raw["arrows"][number] & { stage: number; name: string };

/** The columns and rows a shape covers, first and last included. */
export interface Cells {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A checked description: every name resolves and everything belongs to a stage, counted from 1. */
export interface Description extends Omit<Raw, "shapes" | "frames" | "arrows" | "grid"> {
  columns: number;
  rows: number;
  shapes: Shape[];
  frames: Frame[];
  arrows: Arrow[];
}

export function readDescription(yaml: string): { description?: Description; problems: Problem[] } {
  // This schema reads every value as the text it was written with: 1.0 stays 1.0 and 007 stays 007.
  const document = parseDocument(yaml, { prettyErrors: true, schema: "failsafe" });
  if (document.errors.length) {
    const fix = "Correct the YAML. Text with a colon or # in it needs quotes.";
    return { problems: document.errors.map(({ message }) => ({ element: "board", message, fix })) };
  }
  const aliases: Alias[] = [];
  visit(document, { Alias: (_, alias) => void aliases.push(alias) });
  if (aliases[0]) {
    const message = `uses a YAML alias, "*${aliases[0].source}".`;
    return { problems: [{ element: "board", message, fix: "Write the value out. Text that starts with * needs quotes." }] };
  }
  const raw: unknown = document.toJS();
  const result = schema.safeParse(raw);
  if (result.success) return resolve(result.data);
  const problems = result.error.issues.map(({ path, message }) => {
    const [what = "", fix = `See fixtures/vault/Boards for the format of ${path.join(".") || "a board"}.`] = message.split("\n");
    return { element: nameOf(path, raw), message: message.includes("\n") ? what : `${path.join(".")}: ${what}`, fix };
  });
  return { problems };
}

function nameOf(path: readonly PropertyKey[], raw: unknown): string {
  const [list, key] = path;
  const item: unknown = path.slice(0, 2).reduce<unknown>(
    (value, step) => (typeof value === "object" && value !== null ? (value as Record<PropertyKey, unknown>)[step] : undefined),
    raw,
  );
  const part = (name: string) => {
    const value = typeof item === "object" && item !== null ? (item as Record<string, unknown>)[name] : undefined;
    return typeof value === "string" ? value : undefined;
  };
  const place = typeof key === "number" ? key + 1 : "?";
  if (list === "grid") return "grid";
  if (key !== undefined && list === "shapes") return `shape "${String(key)}"`;
  if (key !== undefined && list === "frames") return part("id") ? `frame "${part("id") ?? ""}"` : `frame ${place}`;
  if (key !== undefined && list === "arrows") return part("from") ?? part("to") ? `arrow "${part("from") ?? "?"} -> ${part("to") ?? "?"}"` : `arrow ${place}`;
  if (typeof key === "number" && list === "stages") return `stage ${key + 1}`;
  return "board";
}

function resolve(raw: Raw): { description?: Description; problems: Problem[] } {
  const problems: Problem[] = [];
  const report = (element: string, message: string, fix: string) => problems.push({ element, message, fix });
  const { grid, shapes, frames, arrows, ...rest } = raw;

  const cells = readGrid(grid, report);
  for (const name of Object.keys(shapes)) {
    const [what = "", fix = ""] = id.safeParse(name).error?.issues[0]?.message.split("\n") ?? [];
    if (what) report(`shape "${name}"`, what, fix);
    if (!cells.has(name)) report(`shape "${name}"`, "is not placed.", "Put its id in the grid.");
  }
  for (const name of cells.keys()) {
    if (!Object.hasOwn(shapes, name)) report("grid", `names "${name}", which is not a shape.`, "Add the shape or correct the id.");
  }

  const arrowIds = arrows.flatMap((arrow) => arrow.id ?? []);
  const ids = [...Object.keys(shapes), ...frames.map((frame) => frame.id), ...arrowIds];
  for (const name of new Set(ids.filter((name, i) => ids.indexOf(name) !== i))) {
    report(`"${name}"`, "is the id of two things.", "Give each its own id.");
  }

  const stageOf = new Map<string, number>();
  raw.stages.forEach(({ show }, i) => {
    for (const name of show) {
      if (!ids.includes(name)) report(`stage ${i + 1}`, `shows "${name}", which does not exist.`, "Correct the id.");
      else if (stageOf.has(name)) report(`stage ${i + 1}`, `shows "${name}" again.`, "Name it once, where it first appears.");
      else stageOf.set(name, i + 1);
    }
  });
  const stage = (name: string, element: string) => {
    const found = stageOf.get(name);
    if (!found) report(element, "never appears.", "Add its id to the show list of a stage.");
    return found ?? 1;
  };

  const placed = Object.entries(shapes).map(([name, value]): Shape => {
    const element = `shape "${name}"`;
    if (value.kind !== "note") {
      if (value.tiles && value.dots) report(element, "has both tiles and dots.", "Keep one of them.");
      if (value.follow && value.follow > (value.tiles?.length ?? value.dots ?? 0)) {
        report(element, `follows tile ${value.follow}, which it does not have.`, "Count from 1 within its tiles or dots.");
      }
    }
    return { ...value, id: name, stage: stage(name, element), cells: cells.get(name) ?? { left: 0, right: 0, top: 0, bottom: 0 } };
  });
  const placedFrames = frames.map((frame): Frame => {
    for (const name of frame.around) {
      if (!Object.hasOwn(shapes, name)) report(`frame "${frame.id}"`, `is around "${name}", which is not a shape.`, "Correct the id.");
    }
    return { ...frame, stage: stage(frame.id, `frame "${frame.id}"`) };
  });
  const linked = arrows.map((arrow): Arrow => {
    const name = `${arrow.from} -> ${arrow.to}`;
    const element = `arrow "${name}"`;
    for (const end of [arrow.from, arrow.to]) {
      if (!Object.hasOwn(shapes, end)) report(element, `points at "${end}", which is not a shape.`, "Correct the id.");
    }
    if (arrow.from === arrow.to) report(element, "starts and ends at the same shape.", "Draw a loop through a second shape.");
    if (arrows.some((other) => other !== arrow && other.from === arrow.from && other.to === arrow.to)) {
      report(element, "is drawn twice.", "Keep one arrow and put both ideas in its label.");
    }
    const both = Math.max(stageOf.get(arrow.from) ?? 1, stageOf.get(arrow.to) ?? 1);
    const own = arrow.id === undefined ? both : (stageOf.get(arrow.id) ?? both);
    if (own < both) report(element, "appears before both its ends.", `Show it in stage ${both} or later.`);
    return { ...arrow, name, stage: own };
  });
  raw.stages.forEach((_, i) => {
    if (![...stageOf.values()].includes(i + 1)) report(`stage ${i + 1}`, "shows nothing new.", "Name what appears, or remove the stage.");
  });

  if (problems.length) return { problems };
  const columns = Math.max(...[...cells.values()].map((cell) => cell.right)) + 1;
  return { description: { ...rest, columns, rows: grid.length, shapes: placed, frames: placedFrames, arrows: linked }, problems };
}

/** Reads the grid like CSS grid areas: a repeated id covers several cells, a dot leaves one empty. */
function readGrid(grid: string[], report: (element: string, message: string, fix: string) => void): Map<string, Cells> {
  const rows = grid.map((row) => row.trim().split(/\s+/));
  const cells = new Map<string, Cells>();
  if (new Set(rows.map((row) => row.length)).size > 1) {
    report("grid", "has rows of different lengths.", "Give every row the same number of names, with a dot for an empty cell.");
  }
  rows.forEach((row, y) => {
    row.forEach((name, x) => {
      if (name === ".") return;
      const known = cells.get(name) ?? { left: x, right: x, top: y, bottom: y };
      cells.set(name, { left: Math.min(known.left, x), right: Math.max(known.right, x), top: known.top, bottom: y });
    });
  });
  for (const [name, { left, right, top, bottom }] of cells) {
    const block = rows.slice(top, bottom + 1).flatMap((row) => row.slice(left, right + 1));
    if (block.some((other) => other !== name)) report("grid", `spreads "${name}" over cells that are not a block.`, "Make its cells one rectangle.");
  }
  return cells;
}
