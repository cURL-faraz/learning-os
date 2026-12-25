import { expect, test } from "vitest";
import { createActiveTime } from "./active-time";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A page that is looked at from 0 on. `run` lets time pass, and gives how many minutes got full. */
function page() {
  const time = createActiveTime();
  let now = 0;
  time.act(now);
  time.look(now, true);
  return {
    act: () => { time.act(now); },
    look: (isVisible: boolean) => time.look(now, isVisible),
    leave: () => { time.leave(); },
    skip: (amount: number) => { now += amount; },
    run: (amount: number, { isVisible = true, isActive = false, every = 5 * SECOND } = {}) => {
      let minutes = 0;
      for (const end = now + amount; now < end; ) {
        now += every;
        if (isActive) time.act(now);
        if (time.look(now, isVisible)) minutes++;
      }
      return minutes;
    },
  };
}

test("a minute is full after a minute, while the learner does something", () => {
  const { run } = page();
  expect(run(55 * SECOND, { isActive: true })).toBe(0);
  expect(run(5 * SECOND, { isActive: true })).toBe(1);
  expect(run(10 * MINUTE, { isActive: true })).toBe(10);
});

test("two minutes after the last thing the learner did it stops, and goes on with the next", () => {
  const { act, run } = page();
  expect(run(60 * MINUTE)).toBe(2);
  act();
  expect(run(60 * MINUTE)).toBe(2);
});

test("a hidden page does not count, and what came before it is kept", () => {
  const { act, look, run } = page();
  expect(run(40 * SECOND, { isActive: true })).toBe(0);
  look(false);
  expect(run(30 * MINUTE, { isVisible: false, every: MINUTE })).toBe(0);
  act();
  look(true);
  expect(run(15 * SECOND)).toBe(0);
  expect(run(5 * SECOND)).toBe(1);
});

test("sleep does not count, also when the page was never hidden", () => {
  const { act, look, run, skip } = page();
  run(30 * SECOND);
  skip(90 * SECOND);
  expect(look(true)).toBe(false);
  // Waking up alone is not something the learner did.
  expect(run(10 * MINUTE)).toBe(0);
  act();
  expect(run(30 * SECOND)).toBe(1);
});

test("what is not a full minute yet goes on with the next screen", () => {
  const { act, leave, look, run, skip } = page();
  run(40 * SECOND);
  leave();
  skip(5 * SECOND);
  act();
  look(true);
  expect(run(15 * SECOND)).toBe(0);
  expect(run(5 * SECOND)).toBe(1);
});
