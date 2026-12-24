import type { AnswerProvider, AskedQuestion } from "./provider";

/** Telegram's own page answers an address of 4,000 characters, and refuses one of 6,000. */
const longestUrl = 4000;

const signs = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The longest beginning of the text that fits, never with half a sign at its end. Empty when none does. */
function cut(text: string, fits: (part: string) => boolean): string {
  if (fits(text)) return text;
  const ends = Array.from(signs.segment(text), ({ index }) => index);
  let [low, high] = [0, ends.length - 1];
  const partAt = (index: number) => `${text.slice(0, ends[index]).trimEnd()}…`;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(partAt(middle))) low = middle;
    else high = middle - 1;
  }
  return low ? partAt(low) : "";
}

function write({ ref, lesson, step }: AskedQuestion, question: string, quote: string): string {
  const text = [
    question,
    ...(quote ? ["", `“${quote}”`] : []),
    "",
    `Lesson: ${lesson.title} (${lesson.id})`,
    `Step${step.number === null ? "" : ` ${step.number}`}: ${step.title}`,
    `ref: ${ref}`,
  ].join("\n");
  // Telegram would read a name at the start as the chat to write to.
  return text.startsWith("@") ? ` ${text}` : text;
}

/** First the quote gives way, then the question. What says where it belongs always stays. */
function writeWithin(asked: AskedQuestion, fits: (text: string) => boolean): string {
  if (fits(write(asked, asked.question, asked.quote))) return write(asked, asked.question, asked.quote);
  // A title is only a help to find the place.
  const title = (text: string) => cut(text, (part) => encodeURIComponent(part).length <= 600);
  const { lesson, step } = asked;
  const short = { ...asked, lesson: { ...lesson, title: title(lesson.title) }, step: { ...step, title: title(step.title) } };
  const quote = cut(asked.quote, (part) => fits(write(short, asked.question, part)));
  const question = quote ? asked.question : cut(asked.question, (part) => fits(write(short, part, "")));
  return write(short, question, quote);
}

const wellFormed = ({ question, quote, lesson, step, ref }: AskedQuestion): AskedQuestion => ({
  ref,
  question: question.toWellFormed(),
  quote: quote.toWellFormed(),
  lesson: { id: lesson.id, title: lesson.title.toWellFormed() },
  step: { number: step.number, title: step.title.toWellFormed() },
});

/** Opens a chat with the question typed in. The learner sends it there: the app has no access to Telegram. */
export function telegram(chat: string): AnswerProvider {
  const urlOf = (text: string) => `https://t.me/${chat}?text=${encodeURIComponent(text)}`;
  return {
    name: "Telegram",
    ask: (question) => {
      const asked = wellFormed(question);
      const text = write(asked, asked.question, asked.quote);
      const typedIn = writeWithin(asked, (part) => urlOf(part).length <= longestUrl);
      return Promise.resolve({ url: urlOf(typedIn), text, isShortened: typedIn !== text });
    },
  };
}
