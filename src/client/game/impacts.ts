import { MAX_TRAFFIC_SWEEP, TRAFFIC_CONTACT_RADIUS, type NearMissTracker } from "./arcade-rewards";

export interface Velocity {
  vx: number;
  vz: number;
}

/** First contact on the same swept circle used for near-miss scoring. */
export function trafficContact(
  previous: NearMissTracker | undefined,
  x: number,
  z: number,
  vx: number,
  vz: number,
) {
  const sx = previous?.previousX ?? x;
  const sz = previous?.previousZ ?? z;
  const dx = x - sx;
  const dz = z - sz;
  const a = dx * dx + dz * dz;
  const b = sx * dx + sz * dz;
  const c = sx * sx + sz * sz - TRAFFIC_CONTACT_RADIUS ** 2;

  if (a > 1e-9 && a <= MAX_TRAFFIC_SWEEP ** 2 && c >= 0 && b < 0 && b * b >= a * c) {
    const t = Math.min(1, c / (-b + Math.sqrt(b * b - a * c)));
    x = sx + t * dx;
    z = sz + t * dz;
  }

  let length = Math.hypot(x, z);

  if (length < 0.0001) {
    x = -vx;
    z = -vz;
    length = Math.hypot(x, z);

    if (!length) {
      return { nx: 1, nz: 0 };
    }
  }

  return { nx: x / length, nz: z / length };
}

/** The normal points away from the obstacle. Equal masses share a traffic impulse. */
export function resolveHit(cab: Velocity, nx: number, nz: number, other?: Velocity) {
  const vx = cab.vx - (other?.vx ?? 0);
  const vz = cab.vz - (other?.vz ?? 0);
  const closing = -(vx * nx + vz * nz);

  if (closing <= 0) {
    return 0;
  }

  const rebound = Math.min(1, Math.max(0, (closing - 2) / 12)) * (other ? 0.36 : 0.23);
  const impulse = (closing * (1 + rebound)) / (other ? 2 : 1);
  const tangent = vx * nz - vz * nx;
  const friction = Math.sign(tangent) * Math.min(Math.abs(tangent) * 0.12, impulse * 0.16);
  const ix = nx * impulse - nz * friction;
  const iz = nz * impulse + nx * friction;
  cab.vx += ix;
  cab.vz += iz;

  if (other) {
    other.vx -= ix;
    other.vz -= iz;
  }

  return closing;
}
