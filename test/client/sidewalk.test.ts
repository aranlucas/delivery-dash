import { Mesh, Raycaster, Vector3 } from "three";
import { expect, test } from "vitest";
import { blockCenter, roadCenter } from "@/shared/city";
import { CROSSING_OFFSET, sidewalkGeometry } from "@/client/game/city/sidewalk";

test("both crosswalks meet a low curb while the sidewalk between them stays raised", () => {
  const walk = new Mesh(sidewalkGeometry());
  walk.position.set(blockCenter(1), 0, blockCenter(1));
  walk.updateMatrixWorld();

  // Sample the curb just over five metres from the road centre, looking down.
  const curbHeight = (x: number) => {
    const origin = new Vector3(x, 1, roadCenter(1) + 5.5);
    const ray = new Raycaster(origin, new Vector3(0, -1, 0));

    return ray.intersectObject(walk)[0]?.point.y;
  };

  expect(curbHeight(roadCenter(1) + CROSSING_OFFSET)).toBeLessThan(0.05);
  expect(curbHeight(roadCenter(2) - CROSSING_OFFSET)).toBeLessThan(0.05);
  expect(curbHeight(blockCenter(1))).toBeGreaterThan(0.15);
});
