import { Mesh, Raycaster, Vector3 } from "three";
import { expect, test } from "vitest";
import { blockCenter, roadCenter } from "@/shared/city";
import {
  CROSSING_OFFSET,
  sidewalkGeometry,
  sidewalkHeight,
  wheelSupport,
} from "@/client/game/city/sidewalk";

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

  for (const x of [
    roadCenter(1) + CROSSING_OFFSET,
    blockCenter(1),
    roadCenter(2) - CROSSING_OFFSET,
  ]) {
    expect(sidewalkHeight(x, roadCenter(1) + 5.5)).toBeCloseTo(curbHeight(x), 2);
  }
});

test("a cab parallel to the curb leans toward the road until all four tyres are up", () => {
  const x = roadCenter(1);
  const z = blockCenter(1);
  const pose = new Vector3();
  expect(wheelSupport(x, z, 0, pose).length()).toBe(0);

  wheelSupport(x + 5.5, z, 0, pose);
  expect(pose.y).toBeCloseTo(0.1, 2);
  expect(pose.x).toBeCloseTo(0);
  expect(pose.z).toBeGreaterThan(0);

  wheelSupport(x + 8, z, 0, pose);
  expect(pose.y).toBeCloseTo(0.2);
  expect(pose.z).toBeCloseTo(0);
});
