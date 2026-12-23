import { lineReader } from "./lines";
import { hasErrors, type FileProblems } from "./problems";

// Boards are placed inside the page, so their stages can be revealed one by one. An SVG there could
// run scripts or load files, so nothing is passed through: it is read tag by tag, everything not on
// these lists is refused, and the result is written anew from the parts that were allowed.
const allowedTags = new Set(
  "svg g defs title desc path rect circle ellipse line polyline polygon text tspan marker clipPath".split(" "),
);
const allowedAttributes = new Set(
  `id role viewBox width height preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry dx dy d points transform
  fill fill-opacity fill-rule clip-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin
  stroke-dasharray stroke-dashoffset stroke-miterlimit opacity visibility vector-effect paint-order
  font-family font-size font-weight font-style letter-spacing text-anchor dominant-baseline textLength
  lengthAdjust direction unicode-bidi xml:space lang clip-path clipPathUnits marker-start marker-mid
  marker-end markerWidth markerHeight markerUnits refX refY orient`.split(/\s+/),
);
const namespace = "http://www.w3.org/2000/svg";
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const skipped = /<\?xml[^>]*\?>|<!--[\s\S]*?-->/y;
const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const attribute = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const words = /[^<]+/y;

/** `aria-` attributes that hold ids. */
const idLists = new Set(
  "aria-labelledby aria-describedby aria-controls aria-owns aria-details aria-flowto aria-activedescendant aria-errormessage".split(" "),
);

/**
 * Every id gets `prefix`, in references too. Boards share a page with each other and with the app,
 * where an id also becomes a global variable: a board must not take over the name of either.
 */
export function readBoardSvg(source: string, problems: FileProblems, prefix: string): string | undefined {
  const open: string[] = [];
  const lineAt = lineReader(source, 1);
  let output = "";
  let roots = 0;
  let at = 0;
  const refuse = (message: string, offset = at) => {
    problems.error(lineAt(offset), message, "Generate the board again; its SVG may only hold plain shapes and text.");
  };
  const next = (pattern: RegExp) => {
    pattern.lastIndex = at;
    return pattern.exec(source);
  };
  const decode = (text: string) =>
    text.replace(
      /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));|&/gi,
      (whole, decimal: string | undefined, hex: string | undefined, name: string | undefined, index: number) => {
        const code = decimal ? parseInt(decimal, 10) : hex ? parseInt(hex, 16) : undefined;
        const character =
          code === undefined
            ? name && Object.hasOwn(entities, name) ? entities[name] : undefined
            : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
        if (character === undefined) refuse(`"${whole}" is not a character this file may use.`, at + index);
        return character ?? "";
      },
    );

  while (at < source.length) {
    const skip = next(skipped);
    if (skip) {
      at += skip[0].length;
      continue;
    }
    const text = next(words);
    if (text) {
      const content = decode(text[0]);
      if (open.length) output += escape(content);
      else if (content.trim()) refuse("There is text outside the drawing.");
      at += text[0].length;
      continue;
    }
    const [whole, closing, name = "", attributes = "", selfClosing] = next(tag) ?? [];
    if (!whole) {
      refuse("This is not a readable SVG tag.");
      break;
    }
    if (closing) {
      if (open.pop() !== name) {
        refuse(`</${name}> closes nothing.`);
        break;
      }
      output += `</${name}>`;
    } else {
      if (!allowedTags.has(name)) refuse(`<${name}> is not allowed.`);
      if (!open.length && (name !== "svg" || ++roots > 1)) refuse("The file must hold exactly one <svg>.");
      output += `<${name}`;
      for (const [, key = "", double, single] of attributes.matchAll(attribute)) {
        const value = decode(double ?? single ?? "");
        if (isAllowed(key, value)) output += ` ${key}="${escape(withPrefix(key, value, prefix))}"`;
        else refuse(`The attribute ${key} on <${name}> is not allowed.`);
      }
      output += ">";
      if (selfClosing) output += `</${name}>`;
      else open.push(name);
    }
    at += whole.length;
  }
  if (!hasErrors(problems.list) && (open.length || !roots)) refuse("The drawing is cut off or empty.");
  return hasErrors(problems.list) ? undefined : output;
}

function withPrefix(key: string, value: string, prefix: string): string {
  if (key === "id") return prefix + value;
  if (idLists.has(key)) return value.split(/\s+/).filter(Boolean).map((id) => prefix + id).join(" ");
  // `isAllowed` let only references of exactly this form through.
  return key.startsWith("data-") || key.startsWith("aria-") ? value : value.replace(/^url\(#/i, `url(#${prefix}`);
}

function isAllowed(key: string, value: string): boolean {
  if (key === "xmlns") return value === namespace;
  if (key === "id") return /^[\w-]+$/.test(value);
  if (/^(aria|data)-[a-z-]+$/.test(key)) return true;
  if (!allowedAttributes.has(key)) return false;
  // Drawing attributes are read as CSS: a url() may only point inside this file, and a backslash could hide one.
  return !value.includes("\\") && (!/url\s*\(/i.test(value) || /^url\(#[\w-]+\)$/.test(value));
}

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
