import type { Pos2 } from "../../shared/city";

export type Vec3 = [number, number, number];

/** Convert an offset inside a yawed group (x across, z along) to an instance in world space. */
export function placeOffset([px, pz]: Pos2, yaw: number, x: number, y: number, z: number): Vec3 {
  const cosine = Math.cos(yaw);
  const sine = Math.sin(yaw);

  return [px + x * cosine + z * sine, y, pz - x * sine + z * cosine];
}
