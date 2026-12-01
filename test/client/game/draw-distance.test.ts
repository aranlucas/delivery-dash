import assert from "node:assert/strict";
import { test } from "vitest";
import {
  DRAW_EVERYTHING,
  RECULL_SECONDS,
  RECULL_STEP,
  shouldRecull,
  type CullState,
} from "@/client/game/city/draw-distance.ts";

const fresh = (): CullState => ({ x: Number.NaN, z: Number.NaN, radius: 0, time: -Infinity });

test("the first frame always picks a set, and a still camera never repicks", () => {
  const last = fresh();
  assert.equal(shouldRecull(last, 0, 0, 340, 0), true);
  assert.equal(shouldRecull(last, 0, 0, 340, 5), false);
});

test("a moving camera repicks after a step, but at most once per interval", () => {
  const last = fresh();
  shouldRecull(last, 0, 0, 340, 0);
  // Moved far enough, but too soon after the last pick: an orbiting camera must not thrash.
  assert.equal(shouldRecull(last, RECULL_STEP * 2, 0, 340, RECULL_SECONDS / 2), false);
  assert.equal(shouldRecull(last, RECULL_STEP * 2, 0, 340, RECULL_SECONDS), true);
});

test("once the range covers the island, further moves stop repacking until it shrinks", () => {
  const last = fresh();
  assert.equal(shouldRecull(last, 0, 0, DRAW_EVERYTHING + 10, 0), true);
  assert.equal(shouldRecull(last, 400, 400, DRAW_EVERYTHING + 900, 10), false);
  assert.equal(shouldRecull(last, 0, 0, 340, 20), true, "coming back down culls again");
});
