"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => { window.print(); }} className="border-edge hover:border-focus bg-paper min-h-12 cursor-pointer rounded-lg border px-5 transition-colors">
      Print
    </button>
  );
}
