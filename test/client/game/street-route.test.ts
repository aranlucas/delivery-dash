import { expect, test } from "vitest";
import { generateCity, roadCenter } from "@/shared/city";
import { buildGrid } from "@/shared/collision";
import { streetRoute } from "@/client/game/street-route";

test("navigation takes a parallel street around a closed block and finishes at the stop", () => {
  const x = roadCenter(4);
  const z = roadCenter(5);
  const closure = { minX: x + 20, maxX: x + 30, minZ: z - 6, maxZ: z + 6, base: 0, top: 8 };

  const city = {
    ...generateCity(31),
    ramps: [],
    buildingAABBs: [closure],
    collisionGrid: buildGrid([closure]),
  };

  const route = streetRoute(city, [x + 50, z]);
  const points = route(x, z);
  expect(points[0]).toEqual([x, z]);
  expect(points.at(-1)).toEqual([x + 50, z]);
  expect(points.some(([, street]) => Math.abs(street - z) >= 50)).toBe(true);
  expect(points).not.toContainEqual([x + 25, z]);
  expect(route(x + 50, z)).toEqual([[x + 50, z]]);
});
