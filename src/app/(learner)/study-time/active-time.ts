const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** The learner may be reading for so long without touching anything. */
const ACTIVE = 2 * MINUTE;
/** How often to look at the time. */
export const LOOK_EVERY = 5 * SECOND;
/** After a longer gap the device slept, or the browser had stopped the page. */
const LONGEST_GAP = 3 * LOOK_EVERY;

/**
 * Adds up the time in which the page was visible and the learner did something in the last two minutes.
 * Times are in milliseconds of a clock that only goes forward. Whatever is in doubt does not count.
 */
export function createActiveTime() {
  let lastAct = -Infinity;
  /** The last look at a page that was visible. */
  let lastLook: number | null = null;
  let counted = 0;

  /** Takes in the time since the last look. Gives true when that makes a minute full. */
  const look = (now: number, isVisible: boolean): boolean => {
    const from = lastLook;
    lastLook = isVisible ? now : null;
    if (from === null || !isVisible) return false;
    if (now - from > LONGEST_GAP) {
      if (lastAct <= from) lastAct = -Infinity;
      return false;
    }
    counted += Math.max(0, Math.min(now, lastAct + ACTIVE) - from);
    if (counted < MINUTE) return false;
    counted -= MINUTE;
    return true;
  };

  return {
    look,
    /** The learner did something. */
    act: (now: number) => { lastAct = now; },
    /** The page is left. What is not a full minute yet goes on with the next one. */
    leave: () => { lastLook = null; },
  };
}
