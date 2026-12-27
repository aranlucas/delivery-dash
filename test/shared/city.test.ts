import assert from "node:assert/strict";
import { test } from "vitest";
import {
  CITY_ZONES,
  blocked,
  generateCity,
  groundHeightAt,
  outwardYaw,
  yawedShellColliders,
  zoneAt,
  type Ramp,
} from "@/shared/city.ts";
import { storefrontModel } from "@/shared/delivery-assets.ts";
import { TARGET_RADIUS } from "@/shared/protocol.ts";

// Authored map features must remain driveable for every procedural building/parking seed.

for (const seed of [1, 99, 777, 2026, 12345]) {
  test(`seed ${seed} has reachable delivery stops and clear landmark approaches`, () => {
    const city = generateCity(seed);
    assert.deepEqual(city, generateCity(seed), "client and worker generation must agree");

    for (const building of city.buildings) {
      assert.equal(zoneAt(building.x, building.z), undefined, "building occupies a reserved plaza");
    }

    for (const place of [...city.restaurants, ...city.houses]) {
      assert.equal(zoneAt(...place.pos), undefined, "delivery shell occupies a reserved plaza");
      assert.equal(blocked(city, ...place.stop, 0), false, `${place.name} has a blocked stop`);
      assert.ok(
        Math.hypot(place.stop[0] - place.pos[0], place.stop[1] - place.pos[1]) < TARGET_RADIUS,
        `${place.name} stop is too far from its address`,
      );
      assert.ok(groundHeightAt(city, ...place.stop, 0) <= 0.4, `${place.name} stop is on a slope`);
    }

    for (const zone of CITY_ZONES) {
      // Landmark drift circuits stay clear. Freight Yard and Sky Jump use straight launch lanes.
      for (let i = 0; zone.ring && i < 64; i++) {
        const angle = (i * Math.PI) / 32;
        const x = zone.x + Math.cos(angle) * 29;
        const z = zone.z + Math.sin(angle) * 29;
        assert.equal(blocked(city, x, z, 0), false, `${zone.name} drift ring obstructed at ${i}`);
      }

      if (zone.radius) {
        assert.equal(blocked(city, zone.x, zone.z, 0), true, "landmark must be solid");
      }

      if (zone.id !== "stunt" && zone.id !== "freight") {
        continue;
      }

      const x = zone.x + (zone.id === "freight" ? 24 : 0);

      for (const direction of [-1, 1]) {
        const ramp: Ramp | undefined = city.ramps.find(
          (r) => r.x === x && r.z === zone.z - direction * 18,
        );

        assert.ok(ramp, "missing authored launch");

        for (let distance = 42; distance >= 26; distance -= 1) {
          assert.equal(
            blocked(city, x, zone.z - direction * distance, 0),
            false,
            "run-up obstructed",
          );
        }

        // Sample the slope as a car climbs it; the shared height solver must agree with rendering.
        let height = 0;

        for (let along = -ramp.length / 2; along <= ramp.length / 2; along += 0.25) {
          const z: number = ramp.z + direction * along;
          height = groundHeightAt(city, x, z, height);
          assert.equal(blocked(city, x, z, height), false, "launch surface blocked");
        }

        assert.ok(Math.abs(height - ramp.height) < 0.001);
        assert.equal(blocked(city, x, zone.z + direction * 40, 0), false, "landing obstructed");
      }
    }
  });
}

test("restaurant corners are solid where the 45 degree shell is drawn", () => {
  const city = generateCity(1);

  for (const place of city.restaurants.filter((entry) => !storefrontModel(entry.name))) {
    const yaw = outwardYaw(place.pos);
    // Local corner of the 8.5 x 6 shell, nudged 0.3 m inside, mapped to world with the shell yaw.
    const [lx, lz] = [4.25 - 0.3, 3 - 0.3];
    const x = place.pos[0] + lx * Math.cos(yaw) + lz * Math.sin(yaw);
    const z = place.pos[1] - lx * Math.sin(yaw) + lz * Math.cos(yaw);
    assert.equal(blocked(city, x, z, 0), true, `${place.name} corner is drivable`);
  }
});

test("yawed shell colliders cover the drawn footprint and stay near it", () => {
  const yaw = Math.PI / 4;
  const boxes = yawedShellColliders([10, -20], yaw, 8.5, 6, 5);

  const covered = (x: number, z: number) =>
    boxes.some((box) => x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ);

  // Local frame of the shell: +x along its width, +z toward its front.
  const local = (x: number, z: number) => {
    const dx = x - 10;
    const dz = z + 20;

    return {
      lx: dx * Math.cos(yaw) - dz * Math.sin(yaw),
      lz: dx * Math.sin(yaw) + dz * Math.cos(yaw),
    };
  };

  for (let x = 0; x <= 20; x += 0.25) {
    for (let z = -30; z <= -10; z += 0.25) {
      const { lx, lz } = local(x, z);
      const inside = Math.abs(lx) < 4.25 && Math.abs(lz) < 3;
      const farOutside = Math.abs(lx) > 4.25 + 1.6 || Math.abs(lz) > 3 + 1.6;

      if (inside) {
        assert.equal(covered(x, z), true, `gap inside the shell at ${x},${z}`);
      } else if (farOutside) {
        assert.equal(covered(x, z), false, `solid far outside the shell at ${x},${z}`);
      }
    }
  }
});
