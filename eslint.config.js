import next from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import { moduleBoundaries } from "./lint/module-boundaries.js";

const rawColour = String.raw`/#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i`;
const colourMessage = "Use a semantic colour token (src/app/tokens.css), not a raw colour.";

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
    plugins: { los: { rules: { "module-boundaries": moduleBoundaries } } },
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
    rules: { "no-restricted-syntax": ["error", inlineServerAction, processEnv] },
  },
  {
    files: ["src/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        inlineServerAction,
        processEnv,
        { selector: `Literal[value=${rawColour}]`, message: colourMessage },
        { selector: `TemplateElement[value.raw=${rawColour}]`, message: colourMessage },
      ],
    },
  },
  {
    files: ["src/env/**", "src/**/*.test.ts", "src/**/*.test.tsx"],
    rules: { "no-restricted-syntax": "off" },
  },
);
