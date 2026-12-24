import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { getOwnFile } from "@/notes";
import { Prose } from "../../../lessons/[id]/prose";
import { PrintButton } from "../../[lesson]/print-button";

export const metadata: Metadata = { title: "Your note" };

/** Undefined for an address that was typed wrong. */
function decode(parts: string[]): string | undefined {
  try {
    return parts.map(decodeURIComponent).join("/");
  } catch {
    return undefined;
  }
}

/** One file from `Notes/Mine/` of the vault. It is changed in Obsidian, never here. */
export default async function OwnFilePage({ params }: { params: Promise<{ path: string[] }> }) {
  await requireLearner();
  const path = decode((await params).path);
  const file = (path === undefined ? null : await getOwnFile(path)) ?? notFound();
  return (
    <article className="mx-auto max-w-[42rem] wrap-anywhere">
      <p dir="auto" className="text-muted">{file.folder}</p>
      <h1 dir="auto" className="mt-1 text-3xl sm:text-4xl">{file.title}</h1>
      <p className="text-muted mt-4 print:hidden">You wrote this in Obsidian. Change it there.</p>
      <div className="mt-6 print:hidden"><PrintButton /></div>
      <div id="note" className="mt-8 scroll-mt-6"><Prose html={file.html} /></div>
    </article>
  );
}
