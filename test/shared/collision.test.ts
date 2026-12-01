import assert from "node:assert/strict";
import { test } from "vitest";
import {
  blocked,
  generateCity,
  roadCenter,
  safeTravel,
  WORLD_HALF,
  type AABB,
} from "@/shared/city.ts";
import { buildGrid, queryRange } from "@/shared/collision.ts";
import { mulberry32 } from "@/shared/rng.ts";

function randomBoxes(seed: number, count: number): AABB[] {
  const random = mulberry32(seed);

  return Array.from({ length: count }, () => {
    const x = (random() - 0.5) * 800;
    const z = (random() - 0.5) * 800;
    const width = 4 + random() * 30;
    const depth = 4 + random() * 30;
    const base = random() * 12;

    return {
      minX: x - width / 2,
      maxX: x + width / 2,
      minZ: z - depth / 2,
      maxZ: z + depth / 2,
      base,
      top: base + 2 + random() * 30,
    };
  });
}

test("queryRange exactly matches a brute-force XZ query", () => {
  const boxes = randomBoxes(777, 300);
  const grid = buildGrid(boxes);
  const random = mulberry32(555);
  const out: number[] = [];

  for (let iteration = 0; iteration < 3000; iteration++) {
    const x = (random() - 0.5) * 900;
    const z = (random() - 0.5) * 900;
    const width = random() * 60;
    const depth = random() * 60;
    const range = [x - width, z - depth, x + width, z + depth] as const;
    const count = queryRange(grid, ...range, out);
    const got = new Set(out.slice(0, count));

    const wanted = new Set(
      boxes.flatMap((box, index) =>
        box.maxX >= range[0] && box.minX <= range[2] && box.maxZ >= range[1] && box.minZ <= range[3]
          ? [index]
          : [],
      ),
    );

    assert.deepEqual(got, wanted);
    assert.equal(count, wanted.size, "query returns each overlapping box once");
  }
});

test("waterfront approaches stop at the city edge and leave the last curbside metre clear", () => {
  const city = generateCity(42);
  const road = roadCenter(5);

  for (const direction of [-1, 1]) {
    const edge = direction * (WORLD_HALF - 5);
    const start = edge - direction * 10;
    const distance = direction * 12;

    assert.equal(blocked(city, edge, road, 0), false, `east-west curb at x=${edge}`);
    assert.equal(blocked(city, road, edge, 0), false, `north-south curb at z=${edge}`);
    // Sample the boundary before the waterfront rail can stop the car.
    assert.equal(blocked(city, edge + direction * 0.01, road, 0), true);
    assert.equal(blocked(city, road, edge + direction * 0.01, 0), true);

    const across = safeTravel(city, start, road, distance, 0, 0);
    const along = safeTravel(city, road, start, 0, distance, 0);
    assert.ok(across > 0.7 && across < 0.9, `east-west approach travels ${across}`);
    assert.ok(along > 0.7 && along < 0.9, `north-south approach travels ${along}`);
  }
});
