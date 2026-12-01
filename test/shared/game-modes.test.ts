import assert from "node:assert/strict";
import { test } from "vitest";
import { blocked, generateCity } from "@/shared/city.ts";
import { comparePlayers, getCheckpoints } from "@/shared/game-modes.ts";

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
