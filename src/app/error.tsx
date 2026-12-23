"use client";

import { PrimaryButton } from "@/ui";

export default function ErrorScreen({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center justify-items-start px-5 py-10 sm:px-8">
      <title>Something went wrong | Learning OS</title>
      <h1>Something went wrong</h1>
      <p className="text-muted mt-5 mb-8 max-w-[46ch] text-xl leading-normal">
        The app could not finish what you asked for. This is often over in a moment.
      </p>
      <PrimaryButton onClick={retry}>Try again</PrimaryButton>
    </main>
  );
}
