import {
  GRID_SIZE,
  WORLD_HALF,
  blocked,
  groundHeightAt,
  roadCenter,
  safeTravel,
  type City,
} from "../../shared/city.ts";

export type RecoveryPose = { x: number; z: number; yaw: number };

type NearbyCar = { x: number; z: number };

type RecoverySpot = { x: number; z: number; axis: "x" | "z"; heading: number; cost: number };

/** About one second of normal acceleration from rest. */
const RUNOUT = 16;

/** Keep the whole car on a flat, clear street. */
function isRecoverySpotClear(city: City, x: number, z: number, traffic: readonly NearbyCar[]) {
  if (traffic.some((car) => Math.hypot(car.x - x, car.z - z) < 7)) {
    return false;
  }

  for (const [dx, dz] of [
    [0, 0],
    [-2, -2],
    [-2, 2],
    [2, -2],
    [2, 2],
  ]) {
    if (blocked(city, x + dx, z + dz, 0)) {
      return false;
    }

    if (groundHeightAt(city, x + dx, z + dz, 0) > 0.05) {
      return false;
    }
  }

  return true;
}

/** Recover locally rather than undoing a drive across the city. Prefer the road matching the heading. */
export function findCarRecovery(
  city: City,
  pose: RecoveryPose,
  fallback: RecoveryPose,
  traffic: readonly NearbyCar[] = [],
): RecoveryPose {
  const spots: RecoverySpot[] = [];
  const edge = WORLD_HALF - 9;

  for (let road = 0; road < GRID_SIZE; road++) {
    const cross = roadCenter(road);

    for (const axis of ["x", "z"] as const) {
      const along = Math.max(-edge, Math.min(edge, axis === "x" ? pose.x : pose.z));
      const heading = axis === "x" ? Math.sin(pose.yaw) : Math.cos(pose.yaw);

      for (const offset of [0, -6, 6, -12, 12, -24, 24, -40, 40]) {
        const x = axis === "x" ? along + offset : cross;
        const z = axis === "z" ? along + offset : cross;
        const cost = Math.hypot(x - pose.x, z - pose.z) + (1 - Math.abs(heading)) * 3;

        spots.push({ x, z, axis, heading, cost });
      }
    }
  }

  // Try the closest streets first so we only sweep paths we might actually use.
  spots.sort((a, b) => a.cost - b.cost);

  for (const { x, z, axis, heading } of spots) {
    if (!isRecoverySpotClear(city, x, z, traffic)) {
      continue;
    }

    // Turn around at a dead end before moving the player farther away.
    const preferred = heading >= 0 ? 1 : -1;

    for (const direction of [preferred, -preferred]) {
      const dx = axis === "x" ? direction * RUNOUT : 0;
      const dz = axis === "z" ? direction * RUNOUT : 0;

      if (safeTravel(city, x, z, dx, dz, 0) === 1) {
        return { x, z, yaw: Math.atan2(dx, dz) };
      }
    }
  }

  return fallback;
}
