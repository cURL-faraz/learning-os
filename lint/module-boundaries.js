import path from "node:path";

/**
 * Every folder directly under `src/` is a module. Other code may import a
 * module only through its index. Works for modules that do not exist yet.
 *
 * @param {string} file absolute path
 * @param {string} src absolute path of `src/`
 */
function locate(file, src) {
  const relative = path.relative(src, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  const [name, ...rest] = relative.split(path.sep);
  return name ? { name, inside: rest.join("/") } : undefined;
}

/** @type {import("eslint").Rule.RuleModule} */
export const moduleBoundaries = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      internal: "Import '@/{{module}}' instead. Only a module's index is public.",
      app: "Nothing may import from src/app.",
    },
  },
  create(context) {
    const src = path.join(context.cwd, "src");

    /** @param {import("estree").Node | null | undefined} node */
    function textOf(node) {
      if (node?.type === "Literal" && typeof node.value === "string") return node.value;
      if (node?.type === "TemplateLiteral" && node.quasis.length === 1) return node.quasis[0]?.value.cooked ?? undefined;
      return undefined;
    }

    /** @param {import("estree").Node | null | undefined} source */
    function check(source) {
      const request = textOf(source);
      if (source && request?.startsWith("@/")) judge(source, path.join(src, request.slice(2)));
      else if (source && request?.startsWith(".")) judge(source, besideThisFile(request));
    }

    /** @param {string} request */
    const besideThisFile = (request) => path.resolve(path.dirname(context.filename), request);

    /**
     * @param {import("estree").Node} source
     * @param {string} target absolute path
     */
    function judge(source, target) {
      const to = locate(target, src);
      if (!to || locate(context.filename, src)?.name === to.name) return;
      if (to.name === "app") {
        // Tests outside src may load pages; that is how the access guard is checked.
        if (locate(context.filename, src)) context.report({ node: source, messageId: "app" });
      } else if (!/^(index(\.[jt]sx?)?)?$/.test(to.inside)) {
        context.report({ node: source, messageId: "internal", data: { module: to.name } });
      }
    }

    return {
      ImportDeclaration: (node) => { check(node.source); },
      ExportNamedDeclaration: (node) => { check(node.source); },
      ExportAllDeclaration: (node) => { check(node.source); },
      ImportExpression: (node) => { check(node.source); },
      "CallExpression[callee.name='require']"(/** @type {import("estree").CallExpression} */ node) {
        check(/** @type {import("estree").Node | undefined} */ (node.arguments[0]));
      },
      // How a worker names its file: new URL("./worker.ts", import.meta.url)
      "NewExpression[callee.name='URL'][arguments.1.object.type='MetaProperty'][arguments.1.property.name='url']"(
        /** @type {import("estree").NewExpression} */ node,
      ) {
        const [source] = node.arguments;
        const address = textOf(/** @type {import("estree").Node | undefined} */ (source));
        // Unlike an import, "x/y.ts" is relative here; only a scheme makes an address absolute.
        if (address?.startsWith("@/")) check(/** @type {import("estree").Node} */ (source));
        else if (source && address !== undefined && !/^[a-z][a-z\d+.-]*:/i.test(address)) {
          judge(source, besideThisFile(address));
        }
      },
    };
  },
};
