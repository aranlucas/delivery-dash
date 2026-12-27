import assert from "node:assert/strict";
import { test } from "vitest";
import { clockOffsetFor, serverNow, useGameStore } from "@/client/store.ts";

test("a device clock that runs ahead or behind is corrected to the server's", () => {
  // Server says 10_000 when this device reads 12_500 (2.5 s fast), and 10_000 at 7_000 (3 s slow).
  assert.equal(clockOffsetFor(10_000, 12_500, 0), -2_500);
  assert.equal(clockOffsetFor(10_000, 7_000, 0), 3_000);
});

test("a message without a server time keeps the previous offset", () => {
  assert.equal(clockOffsetFor(undefined, 5_000, 1_234), 1_234);
});

test("serverNow applies the stored offset to the local clock", () => {
  useGameStore.getState().set({ clockOffset: 5_000 });
  const before = Date.now();
  const value = serverNow();
  const after = Date.now();
  useGameStore.getState().set({ clockOffset: 0 });
  assert.ok(value >= before + 5_000 && value <= after + 5_000);
});
