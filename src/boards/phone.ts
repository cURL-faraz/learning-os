/**
 * How a small screen shows a stage; the viewer and the generator's warning share these numbers.
 * Scales are screen pixels per board unit: text of 16 units is 12px at the usual scale and just
 * under 10px at the least one, below which it can no longer be read.
 */
export const phone = {
  usual: 0.75,
  least: 0.62,
  /** Kept free around what is new, in board units. */
  margin: 6,
  /** The drawing on a phone 375px wide and 667px high, in screen pixels. */
  w: 333,
  h: 398,
};
