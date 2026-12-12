import assert from "node:assert/strict";
import { test } from "vitest";
import {
  WORLD_HALF,
  blocked,
  generateCity,
  groundHeightAt,
  roadCenter,
  safeTravel,
} from "@/shared/city.ts";
import { findCarRecovery } from "@/client/game/car-recovery.ts";

test("recovery from buildings, ramps, roofs and map edges leaves room to accelerate", () => {
  for (const seed of [1, 99, 777, 2026, 12345]) {
    const city = generateCity(seed);
    const spawn = city.spawns[0];
    const fallback = { x: spawn.pos[0], z: spawn.pos[1], yaw: spawn.yaw };

    const positions = [
      ...city.buildings.filter((_, index) => index % 20 === 0),
      ...city.ramps,
      { x: 298, z: 298 },
      { x: -298, z: -298 },
      { x: WORLD_HALF - 5, z: roadCenter(4) },
      { x: roadCenter(4), z: WORLD_HALF - 5 },
    ];

    for (const pose of positions) {
      const recovered = findCarRecovery(city, { ...pose, yaw: Math.PI / 4 }, fallback);
      assert.equal(blocked(city, recovered.x, recovered.z, 0), false, `seed ${seed}`);
      assert.equal(groundHeightAt(city, recovered.x, recovered.z, 0), 0);
      assert.equal(
        safeTravel(
          city,
          recovered.x,
          recovered.z,
          16 * Math.sin(recovered.yaw),
          16 * Math.cos(recovered.yaw),
          0,
        ),
        1,
        `seed ${seed} recovery leaves no room to drive forward`,
      );
      assert.ok(Math.hypot(recovered.x - pose.x, recovered.z - pose.z) < 85);
    }
  }
});

test("reset at the waterfront turns back into town without skipping down the street", () => {
  const city = generateCity(99);
  const coast = -WORLD_HALF + 5;
  const cross = roadCenter(4);
  const west = { x: coast, z: cross, yaw: -Math.PI / 2 };
  const north = { x: cross, z: coast, yaw: Math.PI };

  const eastbound = findCarRecovery(city, west, west);
  assert.equal(eastbound.yaw, Math.PI / 2);
  assert.ok(Math.hypot(eastbound.x - west.x, eastbound.z - west.z) < 10);

  const southbound = findCarRecovery(city, north, north);
  assert.equal(southbound.yaw, 0);
  assert.ok(Math.hypot(southbound.x - north.x, southbound.z - north.z) < 10);
});

test("a clear street preserves the driving direction and avoids nearby traffic", () => {
  const city = generateCity(99);
  const pose = { x: roadCenter(3), z: roadCenter(4), yaw: Math.PI / 2 };
  const recovered = findCarRecovery(city, pose, pose);
  assert.equal(recovered.yaw, Math.PI / 2);
  assert.equal(Math.hypot(recovered.x - pose.x, recovered.z - pose.z), 0);

  const traffic = [
    { x: pose.x, z: pose.z },
    { x: pose.x + 6, z: pose.z },
  ];

  const away = findCarRecovery(city, pose, pose, traffic);

  for (const car of traffic) {
    assert.ok(
      Math.hypot(away.x - car.x, away.z - car.z) >= 7,
      "recovery lands too close to traffic",
    );
  }
});
