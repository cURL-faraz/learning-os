import { z } from "zod";
import type { Lesson, Question, Roadmap } from "@/content";
import type { ReviewItem } from "@/progress";
import type { ParkedQuestion } from "@/questions";

export interface DueInput {
  roadmaps: readonly Roadmap[];
  /** Every lesson the learner started or parked a question in, as far as it can be read. */
  lessons: ReadonlyMap<string, Lesson>;
  doneLessons: ReadonlySet<string>;
  review: readonly ReviewItem[];
  /** Those from quizzes that are to review. */
  quizQuestions: readonly Question[];
  questions: readonly ParkedQuestion[];
  /** Lessons with a mistake in them, which can't be read for now. They keep what was said of them. */
  broken: ReadonlySet<string>;
  /** A roadmap has a mistake in it. Which nodes it gives a lesson is not known for now, so lessons keep the ones they had. */
  hasBrokenRoadmap: boolean;
  /** What was written last, if that is known. */
  previous: Due | null;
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

/** The one rule for "weak": the nodes of everything to review, but for questions that are only due. An exercise counts for its lesson's nodes. */
const weakNodes = (review: readonly ReviewItem[], nodesOf: (lesson: string) => string[]) =>
  unique(review.flatMap((item) => (item.kind === "exercise" ? nodesOf(item.lesson.id) : item.why === "due" ? [] : item.question.nodes)));

export function makeDue({ roadmaps, lessons, doneLessons, review, quizQuestions, questions, broken, hasBrokenRoadmap, previous }: DueInput): Due {
  const nodes = roadmaps.flatMap(({ layers }) => layers.flatMap((layer) => layer.nodes));
  const nodesBefore = new Map(hasBrokenRoadmap ? previous?.taught.map((entry) => [entry.lesson, entry.nodes]) : []);
  const nodesOf = (lesson: string) => unique([...nodes.filter((node) => node.lesson === lesson).map(({ id }) => id), ...(nodesBefore.get(lesson) ?? [])]);
  // What a quiz calls its nodes comes from outside, and others read this file: only a name that is known here is passed on.
  const knownNodes = new Set([...nodes.map(({ id }) => id), ...(hasBrokenRoadmap ? [...(previous?.taught.flatMap((entry) => entry.nodes) ?? []), ...(previous?.weak ?? [])] : [])]);
  const quizNodes = quizQuestions.flatMap((question) => question.nodes).filter((node) => knownNodes.has(node));
  const open = questions.filter(({ ownAnswer, answer }) => ownAnswer === null && answer === null);
  // The exchange takes an answer only for a lesson under "taught", so one with an open question is there too.
  const kept = new Map(previous?.taught.filter(({ lesson }) => broken.has(lesson)).map((entry) => [entry.lesson, entry]));
  const keptNodes = new Set([...broken].flatMap((id) => [...nodesOf(id), ...(kept.get(id)?.nodes ?? [])]));
  const taught = unique([...[...doneLessons].filter((id) => lessons.has(id) || kept.has(id)), ...open.map(({ lessonId }) => lessonId)]);
  return {
    version: 1,
    taught: taught.map((id) => {
      const before = kept.get(id);
      if (before) return before;
      const lesson = lessons.get(id);
      const keyPoints = lesson?.keyPoints ?? (lesson ? [lesson.outcome] : []);
      return { lesson: id, title: visibleText(lesson?.title ?? id), nodes: nodesOf(id), keyPoints: keyPoints.map(visibleText) };
    }),
    weak: unique([...weakNodes(review, nodesOf), ...quizNodes, ...(previous?.weak.filter((node) => keptNodes.has(node)) ?? [])]),
    parked: open.map(({ ref, lessonId, question }) => ({ ref, lesson: lessonId, question: visibleText(question) })).sort((a, b) => (a.ref < b.ref ? -1 : 1)),
  };
}

/** In the order in which it is written. */
export const dueText = ({ version, ...lists }: Due, updatedAt: Date) => `${JSON.stringify({ version, updatedAt: updatedAt.toISOString(), ...lists }, null, 2)}\n`;

const strings = z.array(z.string());
const dueSchema = z.object({
  version: z.literal(1),
  taught: z.array(z.object({ lesson: z.string(), title: z.string(), nodes: strings, keyPoints: strings })),
  weak: strings,
  parked: z.array(z.object({ ref: z.string(), lesson: z.string(), question: z.string() })),
});

/** Null when the text is not a `due.json`. */
export function readDue(text: string): Due | null {
  try {
    return dueSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Says whether a `due.json` differs in nothing but its moment. */
export const saysTheSame = (due: Due, text: string) => JSON.stringify(readDue(text)) === JSON.stringify(due);
