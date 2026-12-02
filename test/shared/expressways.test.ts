import assert from "node:assert/strict";
import { test } from "vitest";
import {
  CITY_ZONES,
  EXPRESSWAYS,
  MEGA_RAMP,
  blocked,
  generateCity,
  groundHeightAt,
  roadCenter,
  type City,
  type Pos2,
} from "@/shared/city.ts";

/** Follow the road surface the way a grounded car does, failing on the first wall it meets. */
function drive(city: City, from: Pos2, to: Pos2, label: string) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  let height = 0;
  let highest = 0;

  for (let along = 0; along <= length; along += 0.5) {
    const t = along / length;
    const x = from[0] + (to[0] - from[0]) * t;
    const z = from[1] + (to[1] - from[1]) * t;
    height = groundHeightAt(city, x, z, height);
    highest = Math.max(highest, height);
    assert.equal(
      blocked(city, x, z, height),
      false,
      `${label} blocked at ${x.toFixed(1)}, ${z.toFixed(1)}`,
    );
  }

  return highest;
}

for (const seed of [1, 2026]) {
  test(`seed ${seed}: every expressway can be driven end to end and from its side ramp`, () => {
    const city = generateCity(seed);

    for (const spec of EXPRESSWAYS) {
      const cross = roadCenter(spec.road);
      const at = (u: number): Pos2 => (spec.axis === "x" ? [u, cross] : [cross, u]);
      const start = roadCenter(spec.from) - 2;
      const end = roadCenter(spec.to) + 2;

      for (const [a, b] of [
        [start, end],
        [end, start],
      ]) {
        const peak = drive(city, at(a), at(b), `${spec.axis}${spec.road} main line`);
        assert.equal(peak, spec.height, `${spec.axis}${spec.road} never reaches its deck`);
      }

      // The mid-route on-ramp climbs from a cross street onto the deck's side.
      const junction = roadCenter(spec.sideRoad);
      const toe = cross + spec.sideFrom * (6.5 + spec.height * 5 + 4);
      const from: Pos2 = spec.axis === "z" ? [toe, junction] : [junction, toe];
      const onto: Pos2 = spec.axis === "z" ? [cross, junction] : [junction, cross];
      assert.equal(drive(city, from, onto, `${spec.axis}${spec.road} side ramp`), spec.height);
    }
  });
}

test("expressway decks and approaches stay off every landmark plaza", () => {
  const city = generateCity(7);

  for (const zone of CITY_ZONES) {
    const inside = (x: number, z: number) =>
      Math.abs(x - zone.x) < zone.half && Math.abs(z - zone.z) < zone.half;

    for (const deck of city.decks) {
      const overlaps =
        deck.maxX > zone.x - zone.half &&
        deck.minX < zone.x + zone.half &&
        deck.maxZ > zone.z - zone.half &&
        deck.minZ < zone.z + zone.half;

      assert.equal(overlaps, false, `a deck crosses ${zone.name}`);
    }

    for (const ramp of city.ramps.filter((r) => r.kind === "grade")) {
      for (let along = -ramp.length / 2; along <= ramp.length / 2; along += 2) {
        for (const across of [-ramp.width / 2, ramp.width / 2]) {
          const x = ramp.x + Math.sin(ramp.yaw) * along + Math.cos(ramp.yaw) * across;
          const z = ramp.z + Math.cos(ramp.yaw) * along - Math.sin(ramp.yaw) * across;
          assert.equal(inside(x, z), false, `an approach ramp enters ${zone.name}`);
        }
      }
    }
  }
});

for (const seed of [3, 404]) {
  test(`seed ${seed}: Sky Jump has a clear run-up, a raised launch allowance and an empty landing`, () => {
    const city = generateCity(seed);
    const zone = CITY_ZONES.find((candidate) => candidate.id === "megaramp");
    assert.ok(zone);

    const megas = city.ramps.filter((ramp) => ramp.launch !== undefined);
    assert.equal(megas.length, 2);

    for (const ramp of megas) {
      assert.ok((ramp.launch ?? 0) > 20, "a mega kicker must out-launch an ordinary lip");
      const direction = Math.cos(ramp.yaw) > 0 ? 1 : -1;
      assert.equal(ramp.z, zone.z - direction * MEGA_RAMP.offset);

      // The boost strip and the run-up behind the toe must be open street.
      for (let back = ramp.length / 2 + 1; back <= MEGA_RAMP.pad + 6; back += 1) {
        assert.equal(blocked(city, ramp.x, ramp.z - direction * back, 0), false, "run-up blocked");
      }

      // A full-speed flight overshoots the opposite kicker; that stretch of street must be open.
      const lip = ramp.z + direction * (ramp.length / 2);

      for (let ahead = 2 * MEGA_RAMP.offset + 14; ahead <= 2 * MEGA_RAMP.offset + 64; ahead += 1) {
        assert.equal(blocked(city, ramp.x, lip + direction * ahead, 0), false, "landing blocked");
      }
    }
  });
}
