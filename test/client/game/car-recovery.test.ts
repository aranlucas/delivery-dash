import assert from "node:assert/strict";
import { test } from "vitest";
import { blocked, generateCity, groundHeightAt, roadCenter, safeTravel } from "@/shared/city.ts";
import { findCarRecovery } from "@/client/game/car-recovery.ts";

test("recovery from buildings, ramps, roofs and map edges finds a flat clear nearby street", () => {
  for (const seed of [1, 99, 777, 2026, 12345]) {
    const city = generateCity(seed);
    const spawn = city.spawns[0];
    const fallback = { x: spawn.pos[0], z: spawn.pos[1], yaw: spawn.yaw };

    const positions = [
      ...city.buildings.filter((_, index) => index % 20 === 0),
      ...city.ramps,
      { x: 298, z: 298 },
      { x: -298, z: -298 },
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
          Math.sin(recovered.yaw),
          Math.cos(recovered.yaw),
          0,
        ),
        1,
        `seed ${seed} recovery leaves no room to drive forward`,
      );
      assert.ok(Math.hypot(recovered.x - pose.x, recovered.z - pose.z) < 85);
    }
  }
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
