"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { PrimaryButton } from "@/ui";

/** Asks the server to make something, and gives how to go to it. When that fails, everything stays and says so. */
export function useStart<T>(make: (choice: T) => Promise<string>) {
  const router = useRouter();
  const [state, setState] = useState<"ready" | "waiting" | "failed">("ready");
  const start = async (choice: T) => {
    if (state === "waiting") return;
    setState("waiting");
    try {
      router.push(await make(choice));
    } catch {
      setState("failed");
    }
  };
  return { start, state };
}

/** `make` gives the address to go to. */
export function StartButton({ make, children }: { make: () => Promise<string>; children: ReactNode }) {
  const { start, state } = useStart(make);
  return (
    <>
      <PrimaryButton isOff={state === "waiting"} onClick={() => { void start(undefined); }}>{children}</PrimaryButton>
      <span role="status" className="order-last w-full empty:hidden">{state === "failed" && "That did not get through. Try it again."}</span>
    </>
  );
}
