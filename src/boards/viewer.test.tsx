import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { BoardViewer, readBoard } from "./index";

vi.mock("next/font/local", () => ({ default: () => ({ className: "hand" }) }));

const svg = readFileSync("fixtures/vault/Boards/agent-loop.light.svg", "utf8");
const read = (text: string) => {
  const result = readBoard(text);
  if (!result.ok) throw new Error(result.reason);
  return result.board;
};

test("a board file is read into its stages, with words for each", () => {
  const board = read(svg);
  expect(board).toMatchObject({ id: "agent-loop", title: "How an agent loop ends", goal: "An agent repeats until a check says it is done." });
  expect(board.stages.map(({ title }) => title)).toEqual([
    "A question arrives",
    "The agent uses a tool",
    'A check asks "done?"',
    "Done means reply",
  ]);
  expect(board.stages[0]?.detail).toBe(
    "Question: What is the weather in Oslo? Agent: picks the next step. Arrow from Question to Agent: starts.",
  );
  expect(board.stages[1]?.detail).toContain("Tools: search, weather.");
  expect(board.stages[1]?.detail).toContain("Memory: What was tried; What came back.");
});

test("the light and the dark file hold the same board", () => {
  expect(read(readFileSync("fixtures/vault/Boards/agent-loop.dark.svg", "utf8"))).toEqual(read(svg));
});

test.each([
  ["a script", svg.replace("</svg>", "<script>alert(1)</script></svg>")],
  ["a picture", svg.replace("</svg>", '<image href="https://example.com/x.png"/></svg>')],
  ["a stylesheet", svg.replace("</svg>", "<style>*{display:none}</style></svg>")],
  ["another website's page", svg.replace("</svg>", "<foreignObject><p>x</p></foreignObject></svg>")],
  ["a colour that is a link", svg.replace('fill="#1e1e1e"', 'fill="url(https://example.com/x)"')],
  ["path data that is not a drawing", svg.replace(/ d="M/, ' d="javascript:M')],
  ["a doctype", `<!DOCTYPE svg [<!ENTITY x "y">]>${svg}`],
  ["a second drawing", svg + svg],
  ["a cut-off file", svg.slice(0, 5000)],
  ["an empty file", ""],
  ["a page", "<html></html>"],
])("a file with %s is not shown", (_name, text) => {
  expect(readBoard(text)).toEqual({ ok: false, reason: expect.any(String) as string });
});

test("a file over 500 KB is refused before it is read", () => {
  const started = performance.now();
  expect(readBoard(`${svg}${" ".repeat(500_000)}`)).toEqual({ ok: false, reason: "The file is larger than 500 KB." });
  expect(readBoard(`${svg}${"\u00e9".repeat(250_000)}`)).toEqual({ ok: false, reason: "The file is larger than 500 KB." });
  expect(performance.now() - started).toBeLessThan(200);
});

test.each([
  ["a very long tag", `<svg${' a="b"'.repeat(80_000)}>`],
  ["a board from before the phone view", svg.replaceAll(/ data-whole="[^"]+"/g, "")],
  ["a box without a size", svg.replace(/data-whole="[^"]+"/, 'data-whole="1 2 0 0"')],
  ["a number without end", svg.replace(/data-focus="\d+/, `data-focus="${"9".repeat(400)}`)],
])("%s gives a reason, never an error", (_name, text) => {
  expect(readBoard(text)).toEqual({ ok: false, reason: expect.any(String) as string });
});

test("an event handler never reaches the page", () => {
  const html = renderToStaticMarkup(<BoardViewer board={read(svg.replace("<path ", '<path onclick="alert(1)" '))} />);
  expect(html).not.toContain("onclick");
  expect(html).not.toContain("alert");
});

test("text that looks like markup stays text", () => {
  const html = renderToStaticMarkup(<BoardViewer board={read(svg.replace("Agent</text>", "&lt;img src=x&gt;</text>"))} />);
  expect(html).toContain("&lt;img src=x&gt;");
  expect(html).not.toContain("<img");
});
