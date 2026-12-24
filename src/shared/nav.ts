/** Absolute bearing from (x, z) to (tx, tz), matching three.js rotation.y. */
export const worldBearing = (x: number, z: number, tx: number, tz: number) =>
  Math.atan2(tx - x, tz - z);

/**
 * Screen-space bearing for a camera looking along `yaw`. CSS rotation is
 * clockwise-positive, while a three.js camera facing +z renders world +x on
 * the left, so the subtraction order is intentionally yaw - worldBearing.
 */
export function relativeBearing(x: number, z: number, yaw: number, tx: number, tz: number): number {
  const delta = yaw - worldBearing(x, z, tx, tz);

  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

type Point = readonly [number, number];

/** How far along `from`→`to` the path enters a circle; 1 when it started inside. */
export function entryFraction(from: Point, to: Point, center: Point, radius: number): number {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const cx = from[0] - center[0];
  const cz = from[1] - center[1];
  const outside = cx * cx + cz * cz - radius * radius;
  const lengthSquared = dx * dx + dz * dz;
  const approach = -(cx * dx + cz * dz);
  const discriminant = approach * approach - lengthSquared * outside;

  if (outside <= 0 || approach <= 0 || discriminant < 0) {
    return 1;
  }

  return Math.min(1, (approach - Math.sqrt(discriminant)) / lengthSquared);
}
