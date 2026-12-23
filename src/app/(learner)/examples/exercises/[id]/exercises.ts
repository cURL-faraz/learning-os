import type { Exercise } from "@/content";

/** Made up for the browser tests. */
export const exercises: Exercise[] = [
  {
    id: "count-boxes",
    title: "Count the full boxes",
    prompt:
      "Write full_boxes(items, size). It returns how many boxes of the given size you can fill completely.\n\nExample: full_boxes(7, 3) returns 2, because one item is left over.",
    starter: "def full_boxes(items, size):\n    boxes = 0\n    # Fill one box after the other.\n    return boxes\n",
    tests: [
      { name: "starts with no boxes for no items", code: "assert full_boxes(0, 3) == 0" },
      {
        name: "leaves the rest out",
        code: `got = full_boxes(7, 3)\nassert got == 2, f"7 items fill 2 boxes of 3. Expected 2, but got {got}"`,
      },
      {
        name: "fills the last box when it fits exactly",
        code: `got = full_boxes(6, 3)\nassert got == 2, f"Expected 2, but got {got}"`,
      },
    ],
    hints: ["Dividing tells you how often one number fits into another.", "Python has // for division without a rest."],
    solution: "def full_boxes(items, size):\n    # Whole division leaves the rest out.\n    return items // size\n",
  },
];
