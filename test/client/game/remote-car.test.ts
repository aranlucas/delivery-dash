import assert from "node:assert/strict";
import { test } from "vitest";
import { rivalKindFor } from "@/client/game/car-geometry.ts";

// Deterministic UUID-shaped ids from a small linear congruential generator.
function syntheticIds(count: number) {
  let state = 12345;

  const hex = (digits: number) => {
    let out = "";

    for (let index = 0; index < digits; index++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      out += (state >>> 28).toString(16);
    }

    return out;
  };

  return Array.from(
    { length: count },
    () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`,
  );
}

test("rival cars are spread across every model, not just the sedan", () => {
  const counts = new Map<string, number>();

  for (const id of syntheticIds(400)) {
    counts.set(rivalKindFor(id), (counts.get(rivalKindFor(id)) ?? 0) + 1);
  }

  assert.deepEqual([...counts.keys()].toSorted(), ["hatch", "sedan", "sports", "van"]);

  for (const count of counts.values()) {
    assert.ok(count >= 60 && count <= 140, `each model gets roughly a quarter, got ${count}`);
  }
});

test("the same id always gets the same model", () => {
  const id = "0b7e9d52-3c41-4a8f-b6d0-5e2f1a9c7d34";
  assert.equal(rivalKindFor(id), rivalKindFor(id));
});
