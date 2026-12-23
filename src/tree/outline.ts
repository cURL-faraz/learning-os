import type { Entry } from "./line";

/** A topic at any depth. Nothing says whether it is optional: the file does not know. */
export interface OutlineNode extends Entry {
  id: string;
  /** Where it stands in the file, from 1. */
  line: number;
  nodes: OutlineNode[];
}

export interface OutlineLayer extends Omit<OutlineNode, "line"> {
  /** Missing for the layer that is made up when the file has only one level. */
  line: number | null;
}

/** Everything the file says, in its order and wording. */
export interface Outline {
  id: string;
  title: string;
  /** The line the title comes from, and all its words. Missing when the title is the file's name. */
  line: number | null;
  text: string;
  /** Percent, when it stands next to the title. */
  completion: number | null;
  layers: OutlineLayer[];
}

/** Every node of a layer, in the order of the file, with the titles it hangs from. */
export function* nodesOf(layer: OutlineLayer): Generator<{ node: OutlineNode; under: string[] }> {
  function* visit(nodes: OutlineNode[], under: string[]): Generator<{ node: OutlineNode; under: string[] }> {
    for (const node of nodes) {
      yield { node, under };
      yield* visit(node.nodes, [...under, node.title]);
    }
  }
  yield* visit(layer.nodes, []);
}
