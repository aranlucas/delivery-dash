/** Re-pick in-range instances only after the camera has moved this far... */
export const RECULL_STEP = 20;

/** ...and no more often than this, so an orbiting City View camera does not repack every frame. */
export const RECULL_SECONDS = 0.35;

/** A range this wide already covers the whole island: draw everything and stop repacking. */
export const DRAW_EVERYTHING = 1500;

/** Camera-relative range for culled batches; height widens it so overviews keep their detail. */
export const drawRadius = (distance: number, cameraHeight: number) =>
  distance + Math.max(0, cameraHeight) * 3;

export type CullState = { x: number; z: number; radius: number; time: number };

/**
 * Whether a culled batch should re-pick its instances this frame. Updates `last` when it does.
 * Once a range covers the island, further moves change nothing until the camera comes back down.
 */
export function shouldRecull(last: CullState, x: number, z: number, radius: number, time: number) {
  const everything = radius >= DRAW_EVERYTHING;

  if (everything && last.radius >= DRAW_EVERYTHING) {
    return false;
  }

  const moved =
    !(Math.hypot(x - last.x, z - last.z) < RECULL_STEP) ||
    Math.abs(radius - last.radius) >= RECULL_STEP ||
    everything;

  if (!moved || time - last.time < RECULL_SECONDS) {
    return false;
  }

  last.x = x;
  last.z = z;
  last.radius = radius;
  last.time = time;

  return true;
}
