import { isAnswered } from "../../../parked/parked-card";
import { MarkIcon } from "../marks/looks";
import type { Parked } from "./use-parked";

/** The questions about the whole step, after its text: so one that is new moves nothing the learner is reading. */
export function StepQuestions({ parked }: { parked: Parked }) {
  const questions = parked.here.filter(({ range }) => !range);
  if (!questions.length) return null;
  return (
    <section aria-label="Questions about this step" className="mx-auto mt-8 w-full max-w-[42rem]">
      <ul className="border-line border-t py-1">
        {questions.map((question) => (
          <li key={question.id}>
            <button
              type="button"
              data-question={question.id}
              aria-haspopup="dialog"
              aria-expanded={parked.isShown([question])}
              onClick={({ currentTarget }) => { parked.toggle([question], currentTarget); }}
              className="hover:text-focus flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-lg py-2 text-start transition-colors"
            >
              <span className="mt-1"><MarkIcon look={isAnswered(question) ? "answered" : "question"} /></span>
              <span className="min-w-0">
                <span className="text-muted block text-sm">{isAnswered(question) ? "Question about this step, answered" : "Question about this step"}</span>
                <span dir="auto" className="line-clamp-2">{question.question}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
