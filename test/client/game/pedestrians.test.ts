import { expect, test } from "vitest";
import { Walker, dodgeDistance } from "@/client/game/pedestrians";
import { generateCity, roadCenter } from "@/shared/city";

test("a walker clears the approaching lane, lands and resumes crossing", () => {
  const city = generateCity(13);
  const x = roadCenter(3);
  const z = roadCenter(3);
  const person = new Walker(x, z, true, 7, 0, 1.5, 0.5);
  person.evade(city, { x, z: z - 15, vx: 0, vz: 20 });
  person.advance(0.25, x, z - 10);
  expect(person.lift).toBeGreaterThan(0.4);
  person.advance(0.5, x, z);
  expect(person.lift).toBe(0);
  expect(Math.abs(person.x - x)).toBeGreaterThan(2.5);

  let returned = false;

  for (let frame = 0; frame < 240; frame++) {
    person.advance(1 / 60, x, z + 30);
    returned ||= Math.abs(person.x - x) < 0.1;
  }

  expect(returned).toBe(true);

  expect(person.x).toBeGreaterThan(x);
  expect(person.x).toBeGreaterThan(x + 2.5);
  expect(person.z).toBeCloseTo(z);
});

test("walkers respond to travel direction and ignore safe passes", () => {
  const vehicle = { x: 0, z: 0, vx: 0, vz: -22 };
  expect(dodgeDistance(0, 10, vehicle)).toBe(0);
  expect(dodgeDistance(6, -10, vehicle)).toBe(0);
  expect(dodgeDistance(0, -10, vehicle)).not.toBe(0);
  expect(dodgeDistance(0, -10, { ...vehicle, vz: 0 })).toBe(0);
});
