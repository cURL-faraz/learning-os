// Signs that a reader cannot see. The exchange's own check refuses the same ones, but for the joiner and
// the look sign inside an emoji, which are allowed here. This file needs no other one, so the rule and its
// tests can be copied as they are.

const hidden = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\ufffd]/u;
/** Not the hidden signs that count as Arabic too, such as its direction mark. */
const arabic = /(?!\p{Cf})\p{Script=Arabic}/u;
const arabicOrMark = /(?!\p{Cf})[\p{Script=Arabic}\p{Mn}]/u;
const picture = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f]/u;
/** Those that may be turned into a picture by the look sign, with the digits of a keycap. */
const canLookLikePicture = /[\p{Extended_Pictographic}\d#*]/u;

/** The text without them. Persian and Arabic keep the few that they are written with. */
export function withoutHidden(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const hasArabic = arabic.test(line);
      const signs = Array.from(line);
      return signs
        .filter((sign, index) => {
          if (!hidden.test(sign) || sign === "\t") return true;
          const [before = "", after = ""] = [signs[index - 1], signs[index + 1]];
          // The zero-width non-joiner stands inside most Persian verbs, and before the ending of an English
          // term, a number or a quote. One is writing. Several in a row can hide a message.
          if (sign === "\u200c") {
            const isAlone = !hidden.test(before) && (!hidden.test(after) || after === "\t");
            return isAlone && ((hasArabic && arabicOrMark.test(before)) || arabic.test(after));
          }
          if (sign === "\u200d") return (hasArabic && arabicOrMark.test(before)) || (picture.test(before) && picture.test(after));
          if (sign === "\ufe0f") return canLookLikePicture.test(before);
          // Marks for one place. Those that turn a whole stretch of text round are never let through.
          return /[\u200e\u200f\u061c]/.test(sign) && hasArabic && !hidden.test(before);
        })
        .join("");
    })
    .join("\n");
}
