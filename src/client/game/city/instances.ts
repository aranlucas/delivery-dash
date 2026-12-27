import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { AABB } from "../../../shared/city";
import { DRAW_EVERYTHING, drawRadius, shouldRecull, type CullState } from "./draw-distance";

export type Instance = {
  pos: [number, number, number];
  scale?: number | [number, number, number];
  rotY?: number;
  rotX?: number;
  color?: string | THREE.Color;
};

/** Draw distances for street-level props: past these they are a few pixels inside the fog. */
export const PROP_DRAW_DISTANCE = 340;

export const TREE_DRAW_DISTANCE = 460;

/** Full transform and colour tables, kept so a culled batch can be repacked without recomputing. */
type InstanceTable = {
  matrices: Float32Array;
  colors: Float32Array | undefined;
  xs: Float32Array;
  zs: Float32Array;
  last: CullState;
};

/**
 * Upload a static batch. With a `drawDistance`, only instances within that distance of the camera
 * are drawn, so a large island's props do not all cost vertex and shadow work every frame. The
 * range grows with camera height, so City View's overview still shows everything.
 */
export function useInstances(
  ref: RefObject<THREE.InstancedMesh | null>,
  items: Instance[],
  drawDistance?: number,
  trackSlots = false,
) {
  const slots = useRef<Int32Array | undefined>(undefined);
  const table = useRef<InstanceTable | undefined>(undefined);

  useLayoutEffect(() => {
    const mesh = ref.current;

    if (!mesh) {
      return;
    }

    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const tilt = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3(1, 0, 0);
    const color = new THREE.Color();

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const s = it.scale ?? 1;
      const sv = Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s);
      q.setFromAxisAngle(up, it.rotY ?? 0);

      if (it.rotX) {
        q.multiply(tilt.setFromAxisAngle(right, it.rotX));
      }

      matrix.compose(new THREE.Vector3(...it.pos), q, sv);
      mesh.setMatrixAt(i, matrix);

      if (it.color) {
        mesh.setColorAt(i, color.set(it.color));
      }
    }

    slots.current = trackSlots ? Int32Array.from(items, (_, i) => i) : undefined;

    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }

    // Bounds cover every instance, so they stay valid (if generous) whatever subset is drawn.
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();

    table.current = drawDistance
      ? {
          matrices: Float32Array.from(mesh.instanceMatrix.array),
          colors: mesh.instanceColor ? Float32Array.from(mesh.instanceColor.array) : undefined,
          xs: Float32Array.from(items, (item) => item.pos[0]),
          zs: Float32Array.from(items, (item) => item.pos[2]),
          last: { x: Number.NaN, z: Number.NaN, radius: 0, time: -Infinity },
        }
      : undefined;
  }, [ref, items, drawDistance, trackSlots]);

  useFrame(({ camera, clock }) => {
    const mesh = ref.current;
    const full = table.current;

    if (!mesh || !full || !drawDistance) {
      return;
    }

    const { x, y, z } = camera.position;
    const radius = drawRadius(drawDistance, y);

    if (!shouldRecull(full.last, x, z, radius, clock.elapsedTime)) {
      return;
    }

    const matrices = mesh.instanceMatrix.array;
    const colors = mesh.instanceColor?.array;
    const limit = radius >= DRAW_EVERYTHING ? Infinity : radius * radius;
    let drawn = 0;
    const visibleSlots = slots.current;
    visibleSlots?.fill(-1);

    for (let index = 0; index < full.xs.length; index++) {
      const dx = full.xs[index] - x;
      const dz = full.zs[index] - z;

      if (dx * dx + dz * dz > limit) {
        continue;
      }

      matrices.set(full.matrices.subarray(index * 16, index * 16 + 16), drawn * 16);

      if (colors && full.colors) {
        colors.set(full.colors.subarray(index * 3, index * 3 + 3), drawn * 3);
      }

      if (visibleSlots) {
        visibleSlots[index] = drawn;
      }

      drawn++;
    }

    mesh.count = drawn;
    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  });

  return slots;
}

/** Box instance that exactly fills a solid AABB, so visuals and collision never disagree. */
export const boxInstance = (box: AABB): Instance => ({
  pos: [(box.minX + box.maxX) / 2, (box.base + box.top) / 2, (box.minZ + box.maxZ) / 2],
  scale: [box.maxX - box.minX, box.top - box.base, box.maxZ - box.minZ],
});
