import type { Exercise } from "@/content";
import { callIn } from "@/python-call";

/** A run that can be stepped through. */
export interface Call {
  /** The call as it is written, or the name of a test that has none. */
  label: string;
  code: string;
}

/** The exercise's own choice first, then the calls of its tests, each once. */
export function callsOf({ trace, tests, solution }: Exercise): Call[] {
  const calls: Call[] = trace === undefined ? [] : [{ label: trace.trim(), code: trace }];
  for (const { name, code } of tests) {
    const call = callIn(code, solution);
    if (call !== null && calls.some(({ label, code: other }) => label === call && (other === trace || other === code))) continue;
    const isTaken = calls.some(({ label }) => label === call);
    calls.push({ label: call === null ? name : isTaken ? `${call} · ${name}` : call, code });
  }
  return calls;
}
