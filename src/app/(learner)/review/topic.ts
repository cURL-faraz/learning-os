import type { ReviewItem } from "@/progress";

/** The element of a question on Review. */
export const questionElementId = (questionId: string) => `question-${questionId}`;

/** A question about this node that was not answered today. */
const isAbout = (topic: string) => (item: ReviewItem) => item.kind === "question" && !item.isAnsweredToday && item.question.nodes.includes(topic);

/** Where Review shows the questions about a node that wait for an answer, or null without any. */
export function topicAddress(topic: string, items: readonly ReviewItem[]): string | null {
  const first = items.find(isAbout(topic));
  return first?.kind === "question" ? `/review?topic=${encodeURIComponent(topic)}#${questionElementId(first.question.id)}` : null;
}

/** The items with those about this node first, and how many these are. */
export function topicFirst(topic: string, items: readonly ReviewItem[]): { items: ReviewItem[]; about: ReviewItem[] } {
  const about = items.filter(isAbout(topic));
  return { items: [...about, ...items.filter((item) => !about.includes(item))], about };
}
