import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { stubEnv } from "../../../../tests/support/env";
import { writeVault } from "../../../../tests/support/vault";
import { VaultStatus } from "./vault-status";

test("each problem says in words whether it is an error or a warning", async () => {
  const files = { "Roadmaps/r.yaml": "id: r\ntitle: R\nlayers: [{ id: l, title: L, nodes: [] }]\nx: 1", "Roadmaps/s.yml": "" };
  stubEnv({ VAULT_FOLDER: await writeVault(files) });
  const text = renderToStaticMarkup(await VaultStatus({})).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  expect(text).toContain("Error Roadmaps/r.yaml:4 Unknown field");
  expect(text).toContain("Warning Roadmaps/s.yml:1 The app does not read this file.");
});
