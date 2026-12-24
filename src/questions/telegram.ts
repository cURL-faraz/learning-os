import type { AnswerProvider, AskedQuestion } from "./provider";

/** Telegram's own page answers an address of 4,000 characters, and refuses one of 6,000. */
const longestUrl = 4000;
/** One message holds 4,096 characters. */
const longestMessage = 4000;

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

/** First the quote gives way, then the question. What says where it belongs always stays whole. */
function writeWithin(asked: AskedQuestion, fits: (text: string) => boolean): string {
  const quote = cut(asked.quote, (part) => fits(write(asked, asked.question, part)));
  const question = quote ? asked.question : cut(asked.question, (part) => fits(write(asked, part, "")));
  return write(asked, question, quote);
}

const wellFormed = ({ question, quote, lesson, step, ref }: AskedQuestion): AskedQuestion => {
  // A title is only a help to find the place.
  const title = (text: string) => cut(text.toWellFormed(), (part) => encodeURIComponent(part).length <= 600);
  return {
    ref,
    question: question.toWellFormed(),
    quote: quote.toWellFormed(),
    lesson: { id: lesson.id, title: title(lesson.title) },
    step: { number: step.number, title: title(step.title) },
  };
};

/** Opens a chat with the question typed in. The learner sends it there: the app has no access to Telegram. */
export function telegram(chat: string): AnswerProvider {
  const urlOf = (text: string) => `https://t.me/${chat}?text=${encodeURIComponent(text)}`;
  return {
    name: "Telegram",
    ask: (question) => {
      const asked = wellFormed(question);
      return Promise.resolve({
        url: urlOf(writeWithin(asked, (text) => urlOf(text).length <= longestUrl)),
        text: writeWithin(asked, (text) => text.length <= longestMessage),
      });
    },
  };
}
