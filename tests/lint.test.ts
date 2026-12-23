import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { expect, test } from "vitest";

// The real config, minus the type-aware rules that need files on disk.
const eslint = new ESLint({ overrideConfig: [tseslint.configs.disableTypeChecked] });

async function problems(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  if (!result) throw new Error(`${filePath} is ignored by lint`);
  return result.messages.map((message) => message.ruleId ?? message.message);
}

const boundary = "los/module-boundaries";

test.each([
  ["alias", "src/scenes/a.ts", `import "@/boards/model";`],
  ["relative path", "src/scenes/a.ts", `import "../boards/model";`],
  ["re-export", "src/scenes/a.ts", `export { x } from "@/boards/model";`],
  ["dynamic import", "src/scenes/a.ts", `void import("@/boards/model");`],
  ["page", "src/app/page.tsx", `import "@/planner/choose";`],
  ["test outside the module", "tests/a.test.ts", `import "@/runner/worker";`],
  ["the app itself", "src/progress/a.ts", `import "@/app/page";`],
  ["dynamic import of a template", "src/scenes/a.ts", "void import(`@/boards/model`);"],
  ["worker address", "src/scenes/a.ts", `new Worker(new URL("../boards/model.ts", import.meta.url));`],
  ["address by alias", "src/scenes/a.ts", `new URL("@/boards/model.ts", import.meta.url);`],
  ["address without a leading dot", "src/proxy.ts", `new URL("boards/model.ts", import.meta.url);`],
  ["address as a template", "src/scenes/a.ts", "new URL(`../boards/model.ts`, import.meta.url);"],
])("another module's internals are refused: %s", async (_name, file, code) => {
  expect(await problems(file, code)).toContain(boundary);
});

test.each([
  ["another module's index", "src/scenes/a.ts", `import "@/boards";`],
  ["own internals", "src/scenes/deep/a.ts", `import "../kit";`],
  ["a package", "src/scenes/a.ts", `import "zod";`],
  ["own worker", "src/scenes/a.ts", `new Worker(new URL("./worker.ts", import.meta.url));`],
  ["a web address", "src/proxy.ts", `new URL("https://example.com/x/y", import.meta.url);`],
  ["an address on another base", "src/scenes/a.ts", `new URL("../boards/model", "https://example.com");`],
  ["a computed import", "src/scenes/a.ts", "export const f = (x: string): unknown => import(`@/boards/${x}`);"],
])("allowed: %s", async (_name, file, code) => {
  expect(await problems(file, code)).not.toContain(boundary);
});

const rawColour = "los/no-raw-colour";

test.each([
  ["a.tsx", `export const A = () => <p style={{ color: "#3cc6e8" }} />;`],
  ["a.tsx", `export const A = () => <p className="text-[#fff]" />;`],
  ["a.tsx", "export const A = (w: string) => <p style={{ border: `${w} solid #22304A` }} />;"],
  ["a.tsx", `export const A = () => <p style={{ color: "rgb(1 2 3)" }} />;`],
  ["a.tsx", `export const A = () => <p className="shadow-[0_0_4px_#000000_inset]" />;`],
  ["a.tsx", `export const A = () => <p className="shadow-[0_0_4px_rgb(0_0_0)]" />;`],
  ["a.ts", `export const line = "#22304a";`],
])("a raw colour is refused in %s: %s", async (file, code) => {
  expect(await problems(`src/scenes/${file}`, code)).toContain(rawColour);
});

test("a folder can be excused from the colour rule and keeps every other rule", async () => {
  const excused = new ESLint({
    overrideConfig: [
      tseslint.configs.disableTypeChecked,
      { files: ["src/boards/**"], rules: { [rawColour]: "off" } },
    ],
  });
  const code = `export const x = [process.env["X"], "#22304a"];`;
  const rules = async (filePath: string) =>
    (await excused.lintText(code, { filePath })).flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId));
  expect(await rules("src/boards/a.ts")).toEqual(["no-restricted-syntax"]);
  expect(await rules("src/scenes/a.ts")).toContain(rawColour);
});

test("components can use a token", async () => {
  const code = `export const A = () => <p className="text-ink" style={{ color: "var(--color-focus)" }} />;`;
  expect(await problems("src/scenes/a.tsx", code)).toEqual([]);
});

test("server actions cannot hide inside a component", async () => {
  const code = `export function A() { async function save() { "use server"; await Promise.resolve(); } return <form action={save} />; }`;
  expect(await problems("src/scenes/a.tsx", code)).toContain("no-restricted-syntax");
});

test("settings are read through the env module only", async () => {
  expect(await problems("src/planner/a.ts", `export const x = process.env["X"];`)).toContain(
    "no-restricted-syntax",
  );
});
