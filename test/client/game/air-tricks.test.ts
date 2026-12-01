import assert from "node:assert/strict";
import { test } from "vitest";
import {
  TRICK_RATES,
  createAirTricks,
  landAirTricks,
  stepAirTricks,
  type AirTrickInput,
  type AirTricks,
} from "@/client/game/air-tricks.ts";

const IDLE: AirTrickInput = { spin: 0, flip: 0, roll: 0 };

const FRAME = 1 / 60;

/** Fly for `seconds`, holding `input` for the first `held` seconds; returns the yaw turned. */
function fly(tricks: AirTricks, input: Partial<AirTrickInput>, held: number, seconds: number) {
  let yaw = 0;

  for (let time = 0; time < seconds - 1e-9; time += FRAME) {
    yaw += stepAirTricks(tricks, time < held ? { ...IDLE, ...input } : IDLE, FRAME);
  }

  return yaw;
}

test("a tapped backflip commits to a full rotation and lands clean", () => {
  const tricks = createAirTricks();
  // A single frame of input; the flip needs 2π / 7.5 ≈ 0.84 s to come round.
  fly(tricks, { flip: -1 }, FRAME, 1);

  assert.equal(tricks.flip.direction, 0, "the flip settles once it is round");
  assert.ok(Math.abs(tricks.flip.angle + Math.PI * 2) < 1e-9);

  const landing = landAirTricks(tricks, 0, 0);
  assert.equal(landing.kind, "clean");
  assert.equal(landing.kind === "clean" && landing.label, "BACKFLIP!");
});

test("touching down halfway through a roll is a wipeout", () => {
  const tricks = createAirTricks();
  fly(tricks, { roll: 1 }, FRAME, Math.PI / TRICK_RATES.roll);

  assert.equal(landAirTricks(tricks, 0, 0).kind, "wipeout");
});

test("a turn within the landing tolerance of upright is completed on touchdown", () => {
  const tricks = createAirTricks();
  // Stop 0.3 rad short of a full roll.
  fly(tricks, { roll: 1 }, FRAME, (Math.PI * 2 - 0.3) / TRICK_RATES.roll);

  const landing = landAirTricks(tricks, 0, 0);
  assert.equal(landing.kind, "clean");
  assert.equal(landing.kind === "clean" && landing.tricks.roll, 1);
});

test("holding a spin chains rotations and turns the car itself", () => {
  const tricks = createAirTricks();
  const yaw = fly(tricks, { spin: 1 }, 1.2, 2.2);

  assert.ok(Math.abs(yaw - Math.PI * 4) < 1e-9, "two full turns of yaw");
  const landing = landAirTricks(tricks, yaw, 0);
  assert.equal(landing.kind === "clean" && landing.label, "720!");
});

test("a finished spin still wipes out if the car lands sideways to its momentum", () => {
  const tricks = createAirTricks();
  const yaw = fly(tricks, { spin: 1 }, FRAME, 1);

  assert.equal(landAirTricks(tricks, yaw, Math.PI / 2).kind, "wipeout");
});

test("mixing trick axes pays more than the same tricks on one axis", () => {
  const mixed = createAirTricks();
  fly(mixed, { flip: 1, roll: 1 }, FRAME, 1);
  const single = createAirTricks();
  fly(single, { flip: 1 }, 1, 1.8);

  const a = landAirTricks(mixed, 0, 0);
  const b = landAirTricks(single, 0, 0);
  assert.ok(a.kind === "clean" && b.kind === "clean");
  assert.equal(a.tricks.flip + a.tricks.roll, b.tricks.flip);
  assert.ok(a.score > b.score);
});

test("plain flight without tricks is judged as no trick at all", () => {
  assert.equal(landAirTricks(createAirTricks(), 1, 0.2).kind, "none");
});
