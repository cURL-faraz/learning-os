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
])("another module's internals are refused: %s", async (_name, file, code) => {
  expect(await problems(file, code)).toContain(boundary);
});

test.each([
  ["another module's index", "src/scenes/a.ts", `import "@/boards";`],
  ["own internals", "src/scenes/deep/a.ts", `import "../kit";`],
  ["a package", "src/scenes/a.ts", `import "zod";`],
])("allowed: %s", async (_name, file, code) => {
  expect(await problems(file, code)).not.toContain(boundary);
});

test.each([
  `export const A = () => <p style={{ color: "#3cc6e8" }} />;`,
  `export const A = () => <p className="text-[#fff]" />;`,
  "export const A = (w: string) => <p style={{ border: `${w} solid #22304A` }} />;",
  `export const A = () => <p style={{ color: "rgb(1 2 3)" }} />;`,
])("components cannot use a raw colour: %s", async (code) => {
  expect(await problems("src/scenes/a.tsx", code)).toContain("no-restricted-syntax");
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
