import { expect, test } from "vitest";
import { parseTheme } from "./index";

test.each([
  ["light", "light"],
  ["dark", "dark"],
  [undefined, "system"],
  ["<script>", "system"],
])("theme cookie %j is read as %s", (cookie, theme) => {
  expect(parseTheme(cookie)).toBe(theme);
});
