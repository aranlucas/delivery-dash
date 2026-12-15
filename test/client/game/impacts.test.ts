import { expect, test } from "vitest";
import { resolveHit, trafficContact } from "@/client/game/impacts.ts";

test("a glancing wall strike sheds sideways motion without stalling the cab", () => {
  const cab = { vx: -4, vz: 30 };
  resolveHit(cab, 1, 0);
  expect(cab.vx).toBeGreaterThan(0);
  expect(cab.vz).toBeGreaterThan(28);
  expect(cab.vz).toBeLessThan(30);
});

test("a head-on collision separates equal cars and conserves their combined momentum", () => {
  const cab = { vx: 20, vz: 0 };
  const other = { vx: -20, vz: 0 };
  resolveHit(cab, -1, 0, other);
  expect(cab.vx).toBeLessThan(0);
  expect(other.vx).toBeGreaterThan(0);
  expect(cab.vx + other.vx).toBeCloseTo(0);
  expect(Math.abs(cab.vx)).toBeLessThan(20);
  const after = { ...cab };
  expect(resolveHit(cab, -1, 0, other)).toBe(0);
  expect(cab).toEqual(after);
});

test("a fast crossing uses the entry side even when the centers have already passed", () => {
  const contact = trafficContact({ previousX: -3, previousZ: 0, previousSpeed: 50 }, 1, 0, 60, 0);
  expect(contact.nx).toBeCloseTo(-1);
  expect(contact.nz).toBeCloseTo(0);
});
