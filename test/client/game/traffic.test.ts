import assert from "node:assert/strict";
import { test } from "vitest";
import { trafficCars, trafficMotion, updateTraffic } from "@/client/game/traffic.ts";
import { WORLD_HALF, type City } from "@/shared/city.ts";

test("traffic follows the room clock on both axes and wraps at the island edge", () => {
  const city: Pick<City, "trafficRoutes"> = {
    trafficRoutes: [
      { axis: "x", cross: 10, offset: WORLD_HALF - 2, direction: 1, speed: 5, color: "red" },
      { axis: "z", cross: -10, offset: -WORLD_HALF + 2, direction: -1, speed: 5, color: "blue" },
    ],
  };

  updateTraffic(city, 1);
  assert.deepEqual(trafficCars, [
    { x: -WORLD_HALF + 3, z: 10, yaw: Math.PI / 2 },
    { x: -10, z: WORLD_HALF - 3, yaw: Math.PI },
  ]);
  updateTraffic({ trafficRoutes: city.trafficRoutes.slice(0, 1) }, 0);
  assert.equal(trafficCars.length, 1, "changing cities removes old traffic");
  assert.equal(trafficCars[0].x, WORLD_HALF - 2, "positions depend on absolute clock time");
});

test("a sideswiped car deflects, then rejoins its moving lane without a permanent offset", () => {
  const city: Pick<City, "trafficRoutes"> = {
    trafficRoutes: [{ axis: "x", cross: 10, offset: 0, direction: 1, speed: 5, color: "red" }],
  };

  updateTraffic(city, 0);
  trafficMotion[0].vz = 15;
  trafficMotion[0].spin = 3;
  updateTraffic(city, 0.25);
  assert.ok(trafficCars[0].z > 11);
  assert.ok(trafficCars[0].yaw > Math.PI / 2);
  updateTraffic(city, 3);
  assert.ok(Math.abs(trafficCars[0].z - 10) < 0.01);
  assert.ok(Math.abs(trafficCars[0].yaw - Math.PI / 2) < 0.01);
  assert.equal(trafficCars[0].x, 15);
});
