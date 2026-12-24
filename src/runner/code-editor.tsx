"use client";

import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from "react";

/** How long Tab leaves the editor after Escape, unless another key is pressed first. */
const LEAVE_MS = 60_000;

const look = EditorView.theme({
  "&": { color: "var(--color-ink)", backgroundColor: "var(--color-surface)" },
  // The box around the editor shows the focus.
  "&.cm-focused": { outline: "none" },
  // 16px keeps phones from zooming in on focus. The panel sets both sizes where the editor has tabs beside it.
  ".cm-scroller": { fontFamily: "var(--font-mono)", fontSize: "var(--code-size, 1rem)", lineHeight: "1.6", minHeight: "11rem", maxHeight: "var(--code-height, 60vh)" },
  ".cm-content": { padding: "0.75rem 0", caretColor: "var(--color-focus)" },
  ".cm-cursor": { borderLeftColor: "var(--color-focus)", borderLeftWidth: "2px" },
  ".cm-gutters": { color: "var(--color-muted)", backgroundColor: "var(--color-surface)", border: "none", paddingLeft: "0.25rem" },
  ".cm-activeLine": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLine": { backgroundColor: "var(--color-paper)" },
  ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "var(--color-line)",
  },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--color-line)" },
});

const colours = HighlightStyle.define([
  { tag: [tags.keyword, tags.bool, tags.null], color: "var(--color-monitor)" },
  { tag: tags.string, color: "var(--color-result)" },
  { tag: tags.number, color: "var(--color-loop)" },
  { tag: tags.comment, color: "var(--color-muted)" },
]);

export interface EditorHandle {
  read: () => string;
  replace: (code: string) => void;
  /** Puts the cursor at the end of a line and moves there. */
  goToLine: (line: number) => void;
}

interface Props {
  handle: Ref<EditorHandle>;
  /** Asked once, in the browser. */
  initialCode: () => string;
  onChange: (code: string) => void;
  onRun: () => void;
  label: string;
  describedBy: string;
}

export function CodeEditor({ handle, initialCode, onChange, onRun, label, describedBy }: Props) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const getInitialCode = useEffectEvent(initialCode);
  const changed = useEffectEvent(onChange);
  const run = useEffectEvent(onRun);

  useEffect(() => {
    if (!parent.current) return;
    const editor = new EditorView({
      parent: parent.current,
      state: EditorState.create({
        doc: getInitialCode(),
        extensions: [
          // The page's policy only allows styles with its nonce.
          EditorView.cspNonce.of(document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? ""),
          EditorView.contentAttributes.of({ tabindex: "0", "aria-label": label, "aria-describedby": describedBy }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changed(update.state.doc.toString());
          }),
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                run();
                return true;
              },
            },
            {
              key: "Escape",
              run: (target) => {
                target.setTabFocusMode(LEAVE_MS);
                return true;
              },
            },
            { key: "Tab", run: insertIndent, shift: indentLess },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          history(),
          lineNumbers(),
          drawSelection(),
          highlightActiveLine(),
          bracketMatching(),
          indentOnInput(),
          indentUnit.of("    "),
          python(),
          syntaxHighlighting(colours),
          look,
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [label, describedBy]);

  useImperativeHandle(handle, () => ({
    read: () => view.current?.state.doc.toString() ?? "",
    replace: (code) => {
      const editor = view.current;
      editor?.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } });
    },
    goToLine: (number) => {
      const editor = view.current;
      if (!editor) return;
      const line = editor.state.doc.line(Math.min(number, editor.state.doc.lines));
      editor.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.from, { y: "center" }) });
      editor.focus();
    },
  }));

  return <div ref={parent} className="isolate border-edge has-focus-visible:outline-focus overflow-hidden rounded-lg border has-focus-visible:outline-2 has-focus-visible:outline-offset-2" />;
}

/** Indents the selected lines, or puts spaces at the cursor up to the next stop. */
function insertIndent(view: EditorView): boolean {
  const { state } = view;
  if (state.selection.ranges.some((range) => !range.empty)) return indentMore(view);
  view.dispatch(
    state.changeByRange((range) => {
      const column = range.head - state.doc.lineAt(range.head).from;
      const insert = " ".repeat(4 - (column % 4));
      return { changes: { from: range.head, insert }, range: range.extend(range.head + insert.length, range.head + insert.length) };
    }),
    { scrollIntoView: true, userEvent: "input" },
  );
  return true;
}
