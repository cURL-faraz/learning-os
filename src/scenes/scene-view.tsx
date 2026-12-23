import type { Scene } from "@/content";

/** A stand-in that says what the scene will show. Ticket 11 replaces it. */
export function SceneView({ scene }: { scene: Scene }) {
  const { text } = scene.props;
  return (
    <section
      aria-label="Scene"
      className="border-edge grid min-h-56 content-center gap-3 rounded-xl border border-dashed p-6 sm:p-10"
    >
      <p className="text-xl font-semibold">
        {scene.type === "tokenizer" ? "See this text cut into tokens" : `A scene: ${scene.type}`}
      </p>
      {typeof text === "string" && (
        <p dir="auto" className="bg-surface border-line rounded-lg border px-4 py-3 font-mono break-words whitespace-pre-wrap">
          {text}
        </p>
      )}
      <p className="text-muted">This scene is not built yet. The lesson works without it.</p>
    </section>
  );
}
