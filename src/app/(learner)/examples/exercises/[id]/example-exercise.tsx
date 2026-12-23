"use client";

import { useState } from "react";
import type { Exercise } from "@/content";
import { ExercisePanel } from "@/runner";

/** Stands in for a lesson step: it lists what the panel reports. */
export function ExampleExercise({ exercise }: { exercise: Exercise }) {
  const [events, setEvents] = useState<string[]>([]);
  const add = (event: string) => {
    setEvents((before) => [...before, event]);
  };
  return (
    <>
      <ExercisePanel
        exercise={exercise}
        onAttempt={({ passed, durationMs }) => {
          if (location.hash === "#cannot-save") throw new Error("The attempt could not be saved.");
          add(`attempt ${passed ? "passed" : "failed"} ${Number.isFinite(durationMs) && durationMs > 0 ? "timed" : "untimed"}`);
        }}
        onSolutionOpened={() => {
          add("solution opened");
        }}
      />
      <ul aria-label="Events" className="sr-only">
        {events.map((event, index) => (
          <li key={index}>{event}</li>
        ))}
      </ul>
    </>
  );
}
