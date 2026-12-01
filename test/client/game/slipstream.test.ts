import assert from "node:assert/strict";
import { test } from "vitest";
import {
  SLINGSHOT_MIN_DRAFT,
  inSlipstream,
  pulledOutOfSlipstream,
  slingshotFor,
} from "@/client/game/slipstream.ts";

// A leader at the origin driving toward +z.
const LEADER = { x: 0, z: 0, yaw: 0 };

test("only the pocket directly behind a car, travelling its way, is a slipstream", () => {
  assert.equal(inSlipstream({ x: 0, z: -10, yaw: 0, speed: 30 }, LEADER), true);
  assert.equal(inSlipstream({ x: 0, z: 10, yaw: 0, speed: 30 }, LEADER), false, "ahead");
  assert.equal(inSlipstream({ x: 4, z: -10, yaw: 0, speed: 30 }, LEADER), false, "beside");
  assert.equal(inSlipstream({ x: 0, z: -40, yaw: 0, speed: 30 }, LEADER), false, "too far");
  assert.equal(inSlipstream({ x: 0, z: -10, yaw: Math.PI, speed: 30 }, LEADER), false, "oncoming");
  assert.equal(inSlipstream({ x: 0, z: -10, yaw: 0, speed: 8 }, LEADER), false, "crawling");
});

test("the wake follows the leader's heading", () => {
  const eastbound = { x: 0, z: 0, yaw: Math.PI / 2 };
  assert.equal(inSlipstream({ x: -10, z: 0, yaw: Math.PI / 2, speed: 30 }, eastbound), true);
  assert.equal(inSlipstream({ x: 0, z: -10, yaw: Math.PI / 2, speed: 30 }, eastbound), false);
});

test("a swerve out of the wake counts as pulling out; dropping back does not", () => {
  assert.equal(pulledOutOfSlipstream({ x: 3.5, z: -5, yaw: 0 }, LEADER), true);
  assert.equal(pulledOutOfSlipstream({ x: 0, z: -30, yaw: 0 }, LEADER), false);
});

test("a slingshot needs a real draft and grows with it, up to a ceiling", () => {
  assert.equal(slingshotFor(SLINGSHOT_MIN_DRAFT - 0.1), undefined);

  const short = slingshotFor(SLINGSHOT_MIN_DRAFT);
  const long = slingshotFor(2);
  const longer = slingshotFor(9);
  assert.ok(short && long && longer);
  assert.ok(long.impulse > short.impulse);
  assert.deepEqual(longer, long);
});
