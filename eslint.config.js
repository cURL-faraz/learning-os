import next from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import { moduleBoundaries } from "./lint/module-boundaries.js";
import { noRawColour } from "./lint/raw-colour.js";

const inlineServerAction = {
  selector: ":function > BlockStatement > ExpressionStatement[directive='use server']",
  message:
    "Put server actions in a file that starts with 'use server', so the access-guard test finds them.",
};
const processEnv = {
  selector: "MemberExpression[object.name='process'][property.name='env']",
  message: "Read settings through @/env.",
};

export default defineConfig(
  globalIgnores([
    ".next/",
    ".worktrees/",
    "coverage/",
    "next-env.d.ts",
    "playwright-report/",
    "public/runner/",
    "test-results/",
  ]),
  next,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    settings: { react: { version: "19.3" } },
    plugins: { los: { rules: { "module-boundaries": moduleBoundaries, "no-raw-colour": noRawColour } } },
    rules: {
      "los/module-boundaries": "error",
      eqeqeq: "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", inlineServerAction, processEnv],
      "los/no-raw-colour": "error",
    },
  },
  {
    files: ["src/env/**", "src/**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": "off" },
  },
  {
    // Files that may name raw colours. Code that must write them into its output, such as a
    // generator of standalone SVG, gets its own narrow entry here, with the reason.
    files: ["src/**/*.test.{ts,tsx}"],
    rules: { "los/no-raw-colour": "off" },
  },
  {
    // Board files stand on their own, outside the app's stylesheet. A test keeps this palette
    // equal to the tokens.
    files: ["src/boards/palette.ts"],
    rules: { "los/no-raw-colour": "off" },
  },
);
