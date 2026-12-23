import { useId, type ReactNode } from "react";
import { Control } from "../kit/control";
import { VisibleText } from "./visible-text";

interface Props {
  text: string;
  startText: string;
  /** What the line below the field shows. It may be a little behind, so that typing stays fast. */
  shownText: string;
  onChange: (text: string) => void;
  /** What the scene says about the text. */
  children: ReactNode;
}

export function TextField({ text, startText, shownText, onChange, children }: Props) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="font-medium">
        Change this text
      </label>
      <textarea
        id={id}
        value={text}
        dir="auto"
        rows={2}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="bg-surface border-edge mt-1.5 mb-2 block field-sizing-content max-h-40 min-h-12 w-full resize-none rounded-lg border px-3.5 py-2.5 text-lg"
      />
      <VisibleText text={shownText} />
      {children}
      <Control
        isOff={text === startText}
        onPress={() => {
          onChange(startText);
        }}
      >
        Back to the start text
      </Control>
    </div>
  );
}
