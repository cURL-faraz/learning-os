"use client";

import { useOptimistic } from "react";
import type { Depth } from "@/progress";
import { pickDepth } from "../actions";

const names: Record<Depth, string> = { "job-ready": "Job-ready", deep: "Deep" };

/** Which nodes are shown. It moves at once, and the path follows. */
export function DepthSwitch({ depth }: { depth: Depth }) {
  const [shown, setShown] = useOptimistic(depth);
  return (
    <form
      action={async (form) => {
        setShown(form.get("depth") === "deep" ? "deep" : "job-ready");
        await pickDepth(form);
      }}
    >
      <fieldset className="border-line flex w-fit rounded-full border p-0.5">
        <legend className="sr-only">Depth</legend>
        {(["job-ready", "deep"] as const).map((choice) => (
          <button
            key={choice}
            type="submit"
            name="depth"
            value={choice}
            aria-pressed={shown === choice}
            className="text-muted hover:text-ink aria-pressed:bg-line aria-pressed:text-ink min-h-11 cursor-pointer rounded-full px-5 transition-colors"
          >
            {names[choice]}
          </button>
        ))}
      </fieldset>
    </form>
  );
}
