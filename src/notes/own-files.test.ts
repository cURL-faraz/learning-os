import { expect, test } from "vitest";
import { stubEnv } from "../../tests/support/env";
import { writeVault } from "../../tests/support/vault";
import { getOwnFile, getOwnFiles, textOfFile } from "./index";

test("own files are read as text that is safe to show and to search", async () => {
  stubEnv({
    VAULT_FOLDER: await writeVault({
      "Roadmaps/r.yaml": "id: r\ntitle: R\nlayers: [{ id: l, title: L, nodes: [] }]",
      "Notes/Mine/Week 1/plan.md": "---\ntags: [a]\n---\n# Plan\n\n**Bold** [[Other]] <script>alert(1)</script> [x](javascript:alert(1))",
      "Notes/Mine/rule.md": "One\n\n---\n\nTwo",
    }),
  });
  const { files, unread } = await getOwnFiles();
  expect(files.map(({ path, title, folder }) => [path, title, folder])).toEqual([["Week 1/plan.md", "plan", "Notes/Mine/Week 1"], ["rule.md", "rule", "Notes/Mine"]]);
  expect(unread).toEqual([]);
  const [plan, rule] = files;
  expect(plan?.html).toContain("<strong>Bold</strong> [[Other]]");
  expect(plan?.html).not.toMatch(/<script|<a |tags:/);
  expect(plan && textOfFile(plan).text).toContain("Bold [[Other]]");
  expect(rule?.html).toMatch(/One[^]*Two/);
  expect(await getOwnFile("Week 1/plan.md")).toEqual(plan);
  for (const path of ["../../Roadmaps/r.yaml", "nothing.md", "", "__proto__"]) expect(await getOwnFile(path)).toBeNull();
});
