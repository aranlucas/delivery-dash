import assert from "node:assert/strict";
import { test } from "vitest";
import { blocked, generateCity } from "@/shared/city.ts";
import { comparePlayers, courseKey, dailyCourseSeed, getCheckpoints } from "@/shared/game-modes.ts";

for (const seed of [1, 99, 777, 2026, 12345]) {
  test(`seed ${seed} has eight repeatable checkpoints without overlapping consecutive stops`, () => {
    const city = generateCity(seed);
    const checkpoints = getCheckpoints(city);
    assert.equal(checkpoints.length, 8);
    assert.deepEqual(
      checkpoints.map(({ stop }) => stop),
      getCheckpoints(generateCity(seed)).map(({ stop }) => stop),
    );

    for (const { name, stop } of checkpoints) {
      assert.equal(blocked(city, ...stop, 0), false, `${name} has a blocked checkpoint`);
    }

    for (let index = 1; index < checkpoints.length; index++) {
      assert.ok(
        Math.hypot(
          checkpoints[index].stop[0] - checkpoints[index - 1].stop[0],
          checkpoints[index].stop[1] - checkpoints[index - 1].stop[1],
        ) >= 20,
        "consecutive checkpoints must not overlap their target radii",
      );
    }
  });
}

test("standings rank completed deliveries or reached checkpoints by race mode", () => {
  const a = { id: "a", deliveries: 2, orderIndex: 3, checkpointIndex: 0 };
  const b = { id: "b", deliveries: 1, orderIndex: 4, checkpointIndex: 0 };
  assert.ok(comparePlayers("delivery", a, b) < 0);
  assert.ok(comparePlayers("rush", a, b) < 0);
  assert.ok(
    comparePlayers("checkpoint", { ...a, checkpointIndex: 4 }, { ...b, checkpointIndex: 5 }) > 0,
  );
});

test("the daily course changes at midnight UTC and at no other time", () => {
  assert.equal(dailyCourseSeed(Date.UTC(2026, 11, 23)), 20261223);
  assert.equal(dailyCourseSeed(Date.UTC(2026, 11, 23, 23, 59, 59, 999)), 20261223);
  assert.equal(dailyCourseSeed(Date.UTC(2026, 11, 24)), 20261224);
  assert.equal(dailyCourseSeed(Date.UTC(2027, 0, 1)), 20270101);
});

test("a course key matches the same gates and nothing else", () => {
  const city = generateCity(20261223);
  const key = courseKey(20261223, city);
  assert.equal(courseKey(20261223, generateCity(20261223)), key);
  assert.notEqual(courseKey(20261224, generateCity(20261224)), key);

  const [first] = getCheckpoints(city);
  first.stop[0] += 5;
  assert.notEqual(courseKey(20261223, city), key, "same seed, but a gate moved");
});
