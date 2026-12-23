"use client";

import { useState } from "react";
import { BoardViewer, type Board } from "@/boards";

/** Stands in for a lesson step: it goes on once the board has been passed. */
export function ExampleStep({ board }: { board: Board }) {
  const [isPassed, setIsPassed] = useState(false);
  return (
    <>
      <BoardViewer
        board={board}
        onPassed={() => {
          setIsPassed(true);
        }}
      />
      {isPassed && <p className="mt-4">The step goes on.</p>}
    </>
  );
}
