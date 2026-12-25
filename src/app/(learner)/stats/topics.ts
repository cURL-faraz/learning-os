import type { Lesson, Roadmap } from "@/content";
import { titleOfNode } from "@/planner";
import type { Review } from "@/progress";
import type { Strength } from "@/stats";
import { topicAddress } from "../review/topic";

/** A node with answers. */
export interface Topic extends Strength {
  id: string;
  title: string;
  /** What helps with it, or null when nothing can be opened. */
  help: { href: string; name: "Go to its questions" | "Open its lesson" } | null;
  /** It was answered today, and no question of it waits. More of it today would only repeat what was just seen. */
  isDoneToday: boolean;
}

const order: Record<Strength["level"], number> = { weak: 0, "getting-there": 1, strong: 2, "too-early": 3 };
const shareOf = ({ results }: Strength) => results.reduce((sum, result) => sum + { "got-it": 1, partly: 0.5, "not-yet": 0 }[result], 0) / results.length;

/** Every node on a roadmap that has answers, the weakest first. A node on two roadmaps is one topic. */
export function topicsOf(roadmaps: readonly Roadmap[], strengths: ReadonlyMap<string, Strength>, lessons: ReadonlyMap<string, Lesson>, review: Review | null): Topic[] {
  const topics = new Map<string, Topic>();
  for (const node of roadmaps.flatMap(({ layers }) => layers.flatMap(({ nodes }) => nodes))) {
    const { id, lesson } = node;
    const strength = strengths.get(id);
    // One of two roadmaps may have the node without its lesson.
    if (!strength || topics.get(id)?.help) continue;
    const questions = topicAddress(id, review?.items ?? []);
    const help = questions
      ? ({ href: questions, name: "Go to its questions" } as const)
      : lesson !== undefined && lessons.has(lesson)
        ? ({ href: `/lessons/${lesson}`, name: "Open its lesson" } as const)
        : null;
    topics.set(id, { ...strength, id, title: titleOfNode(node, lessons), help, isDoneToday: strength.isAnsweredToday && !questions });
  }
  return [...topics.values()].sort((a, b) => order[a.level] - order[b.level] || shareOf(a) - shareOf(b));
}
