import { toAsciiDigits } from "./line";

const MAX_LENGTH = 60;

/** One title that needs an id. `parent` is what it hangs from. */
export interface Named {
  title: string;
  parent: Named | undefined;
}

/**
 * An id for each title, in the same order: made from its words, so it survives moving or adding other
 * entries. A title that is there more than once gets its parent's title in front, everywhere.
 */
export function assignIds(entries: readonly Named[], fallback: string): string[] {
  const slugs = new Map<string, string>();
  const slugOf = ({ title }: Named) => {
    const slug = slugs.get(title) ?? slugify(title, fallback);
    slugs.set(title, slug);
    return slug;
  };
  const paths = new Map<Named, string>();
  const pathOf = (entry: Named): string => {
    const path = paths.get(entry) ?? hash(`${entry.parent ? pathOf(entry.parent) : ""}/${entry.title}`);
    paths.set(entry, path);
    return path;
  };
  const spellings: ((entry: Named) => string)[] = [
    slugOf,
    (entry) => (entry.parent ? `${slugOf(entry.parent)}-${slugOf(entry)}` : slugOf(entry)),
    (entry) => (entry.parent ? `${slugOf(entry.parent)}-${slugOf(entry)}-${pathOf(entry)}` : slugOf(entry)),
  ];

  const ids = new Map<Named, string>();
  const taken = new Set<string>();
  let waiting = entries;
  for (const spell of spellings) {
    const uses = new Map<string, number>();
    for (const entry of waiting) uses.set(spell(entry), (uses.get(spell(entry)) ?? 0) + 1);
    const left: Named[] = [];
    for (const entry of waiting) {
      const id = spell(entry);
      if (uses.get(id) !== 1 || taken.has(id)) left.push(entry);
      else {
        ids.set(entry, id);
        taken.add(id);
      }
    }
    waiting = left;
  }
  // The same title twice under one parent: only their order tells them apart.
  const last = new Map<string, number>();
  for (const entry of waiting) {
    const base = entry.parent ? `${slugOf(entry.parent)}-${slugOf(entry)}` : slugOf(entry);
    let count = last.get(base) ?? 0;
    let id: string;
    do {
      count += 1;
      id = count === 1 ? base : `${base}-${count}`;
    } while (taken.has(id));
    last.set(base, count);
    ids.set(entry, id);
    taken.add(id);
  }
  return entries.map((entry) => ids.get(entry) ?? fallback);
}

// Readable enough to recognise the title. Short vowels are not written in Persian, Arabic or Hebrew.
const LATIN: Readonly<Record<string, string>> = {
  ...pairs("ابپتثجچحخدذرزژسشصضطظعغفقکكگلمنوهیيىةءـٱە", "a b p t s j ch h kh d z r z zh s sh s z t z a gh f q k k g l m n v h y y a h - - a h"),
  ...pairs("абвгдежзиклмнопрстуфхцчшщъыьэюяіѓєґ", "a b v g d e zh z i k l m n o p r s t u f kh ts ch sh shch - y - e yu ya i g ye g"),
  ...pairs("αβγδεζηθικλμνξοπρσςτυφχψω", "a v g d e z i th i k l m n x o p r s s t y f ch ps o"),
  ...pairs("אבגדהוזחטיכךלמםנןסעפףצץקרשת", "a b g d h v z ch t y k k l m m n n s a p p ts ts k r sh t"),
  ...pairs("ßøłæœđðþı", "ss o l ae oe d d th i"),
};

function pairs(letters: string, latin: string): Record<string, string> {
  const spelled = latin.split(" ");
  return Object.fromEntries(Array.from(letters, (letter, index) => [letter, (spelled[index] ?? "").replace("-", "")]));
}

export function slugify(title: string, fallback: string): string {
  let slug = "";
  let isComplete = true;
  let gap = false;
  // C, C++ and C# are different topics. Only the text of a link is worth reading.
  const words = title
    .slice(0, 4 * MAX_LENGTH)
    .replace(/\]\([^)]*\)/g, "] ")
    .replace(/(?<=\p{L})\+\+/gu, " plus plus ")
    .replace(/(?<=\p{L})#/gu, " sharp ")
    .replace(/['’]/g, "");
  for (const char of toAsciiDigits(words).normalize("NFKD").toLowerCase().normalize("NFKD")) {
    if (/\p{M}/u.test(char)) continue;
    const latin = /[a-z0-9]/.test(char) ? char : LATIN[char];
    if (latin === undefined) {
      if (/[\p{L}\p{N}]/u.test(char)) isComplete = false;
      gap = true;
    } else if (latin) {
      if (gap && slug) slug += "-";
      gap = false;
      slug += latin;
    }
  }
  if (!slug) return `${fallback}-${hash(title)}`;
  if (slug.length > MAX_LENGTH || title.length > 4 * MAX_LENGTH) {
    const cut = slug.slice(0, MAX_LENGTH - 8);
    const end = cut.lastIndexOf("-");
    slug = end > 20 ? cut.slice(0, end) : cut.replace(/-$/, "");
    isComplete = false;
  }
  return isComplete ? slug : `${slug}-${hash(title)}`;
}

/** FNV-1a. Seven characters that depend on every character of the text. */
function hash(text: string): string {
  let value = 0x811c9dc5;
  for (const char of text.normalize("NFKC")) {
    value = Math.imul(value ^ (char.codePointAt(0) ?? 0), 0x01000193);
  }
  return (value >>> 0).toString(36).padStart(7, "0");
}
