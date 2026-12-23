// Digits and letters end a colour but an underscore does not: Tailwind writes spaces as `_`.
export const rawColour =
  /#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![0-9a-z])|(?<![0-9a-z])(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

/** @type {import("eslint").Rule.RuleModule} */
export const noRawColour = {
  meta: {
    type: "problem",
    schema: [],
    messages: { raw: "Use a semantic colour token (src/app/tokens.css), not a raw colour." },
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === "string" && rawColour.test(node.value)) {
          context.report({ node, messageId: "raw" });
        }
      },
      TemplateElement(node) {
        if (rawColour.test(node.value.raw)) context.report({ node, messageId: "raw" });
      },
    };
  },
};
