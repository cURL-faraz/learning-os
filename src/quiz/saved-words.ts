import { and, eq, inArray } from "drizzle-orm";
import { getDb, interview } from "@/db";
import { getQuizAnswers } from "@/progress";

/** A short question in a quiz or an interview. */
export interface AskedPlace {
  kind: "quiz" | "interview";
  id: string;
  questionId: string;
}

/** What the learner's own words for each of these are, as far as they are saved. For a browser that did not hear of it. */
export async function getSavedWords(learnerId: string, places: readonly AskedPlace[]): Promise<(string | null)[]> {
  const db = await getDb();
  const idsOf = (kind: AskedPlace["kind"]) => [...new Set(places.flatMap((place) => (place.kind === kind ? place.id : [])))];
  const answers = await getQuizAnswers(db, learnerId, idsOf("quiz"));
  const ids = idsOf("interview");
  const rows = ids.length ? await db.select({ id: interview.id, given: interview.given }).from(interview).where(and(eq(interview.learnerId, learnerId), inArray(interview.id, ids))) : [];
  const given = new Map(rows.map((row) => [row.id, row.given]));
  return places.map(({ kind, id, questionId }) => (kind === "quiz" ? answers.get(id)?.get(questionId)?.response : given.get(id)?.[questionId])?.[0] ?? null);
}
