import type { Metadata } from "next";
import { PrimaryLink } from "@/ui";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center justify-items-start px-5 py-10 sm:px-8">
      <h1>There is no page here</h1>
      <p className="text-muted mt-5 mb-8 max-w-[46ch] text-xl leading-normal">
        The address may be mistyped, or the page has moved.
      </p>
      <PrimaryLink href="/">Go to Today</PrimaryLink>
    </main>
  );
}
