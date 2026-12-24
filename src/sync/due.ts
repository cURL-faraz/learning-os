import { z } from "zod";
import type { Lesson, Roadmap } from "@/content";
import type { ReviewItem } from "@/progress";
import type { ParkedQuestion } from "@/questions";

export interface DueInput {
  roadmaps: readonly Roadmap[];
  /** Every lesson the learner started or parked a question in, as far as it can be read. */
  lessons: ReadonlyMap<string, Lesson>;
  doneLessons: ReadonlySet<string>;
  review: readonly ReviewItem[];
  questions: readonly ParkedQuestion[];
}

/** What `due.json` says, but for `updatedAt`. */
export interface Due {
  version: 1;
  taught: { lesson: string; title: string; nodes: string[]; keyPoints: string[] }[];
  weak: string[];
  parked: { ref: string; lesson: string; question: string }[];
}

/**
 * Without what cannot be seen. The check of the exchange refuses such signs, and an author has to be able
 * to copy a question word for word. Only the joiners and direction marks that Persian and Arabic need stay.
 */
export function visibleText(text: string): string {
  return text
    .toWellFormed()
    .replace(/\r\n?|[\p{Zl}\p{Zp}]/gu, "\n")
    .replace(/\p{Zs}/gu, " ")
    .replace(/(?![\n\t\u061c\u200c-\u200f])[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800\ufffd]/gu, "")
    .replace(/(?<![\p{Script=Arabic}\p{Mn}])[\u200c\u200d]+|(?<=[\u200c\u200d])[\u200c\u200d]+/gu, "")
    .split("\n")
    .map((line) => (/\p{Script=Arabic}/u.test(line) ? line.replace(/(?<=[\u061c\u200c-\u200f])[\u061c\u200e\u200f]+/gu, "") : line.replace(/[\u061c\u200c-\u200f]/gu, "")))
    .join("\n");
}

const unique = (items: readonly string[]) => [...new Set(items)].sort();

/** The one rule for "weak": the nodes of everything on the Review screen. An exercise counts for its lesson's nodes. */
const weakNodes = (review: readonly ReviewItem[], nodesOf: (lesson: string) => string[]) =>
  unique(review.flatMap((item) => (item.kind === "question" ? item.question.nodes : nodesOf(item.lesson.id))));

export function makeDue({ roadmaps, lessons, doneLessons, review, questions }: DueInput): Due {
  const nodes = roadmaps.flatMap(({ layers }) => layers.flatMap((layer) => layer.nodes));
  const nodesOf = (lesson: string) => unique(nodes.filter((node) => node.lesson === lesson).map(({ id }) => id));
  const open = questions.filter(({ ownAnswer, answer }) => ownAnswer === null && answer === null);
  // The exchange takes an answer only for a lesson under "taught", so one with an open question is there too.
  const taught = unique([...[...doneLessons].filter((id) => lessons.has(id)), ...open.map(({ lessonId }) => lessonId)]);
  return {
    version: 1,
    taught: taught.map((id) => {
      const lesson = lessons.get(id);
      const keyPoints = lesson?.keyPoints ?? (lesson ? [lesson.outcome] : []);
      return { lesson: id, title: visibleText(lesson?.title ?? id), nodes: nodesOf(id), keyPoints: keyPoints.map(visibleText) };
    }),
    weak: weakNodes(review, nodesOf),
    parked: open.map(({ ref, lessonId, question }) => ({ ref, lesson: lessonId, question: visibleText(question) })).sort((a, b) => (a.ref < b.ref ? -1 : 1)),
  };
}

/** In the order in which it is written. */
export const dueText = ({ version, ...lists }: Due, updatedAt: Date) => `${JSON.stringify({ version, updatedAt: updatedAt.toISOString(), ...lists }, null, 2)}\n`;

const storedSchema = z.object({ version: z.literal(1), taught: z.unknown(), weak: z.unknown(), parked: z.unknown() });

/** Says whether a `due.json` differs in nothing but its moment. */
export function saysTheSame(due: Due, text: string): boolean {
  try {
    const { version, taught, weak, parked } = storedSchema.parse(JSON.parse(text));
    return JSON.stringify({ version, taught, weak, parked }) === JSON.stringify(due);
  } catch {
    return false;
  }
}
