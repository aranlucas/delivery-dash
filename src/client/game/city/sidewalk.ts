import { CAR_SPECS, wheelPositions } from "../car-geometry";
import * as THREE from "three";
import { BLOCK_SIZE, GRID_SIZE, PITCH, blockCenter, zoneAt } from "../../../shared/city";

export const WALK_HEIGHT = 0.2;
export const INNER_EDGE = (BLOCK_SIZE - 1) / 2;
export const CROSSING_CENTER = INNER_EDGE - 2.1;
export const CROSSING_OFFSET = PITCH / 2 - CROSSING_CENTER;
export const CROSSING_WIDTH = 2.8;

// Sweep one side of the block from the paving out to the asphalt. The last
// 45 degrees at each end meet the next side, including the gutter and lip.
const corner = 1.7;
export const HALF_STRIP = INNER_EDGE + corner;
export const STRIP_DEPTH = 3;

// Outward distance, height above the road and distance down the texture.
// The vertical curb face gets its own UV space even at a shallow viewing angle.
const profile = [
  [0, WALK_HEIGHT, 0],
  [1.8, WALK_HEIGHT, 1.8],
  [2.1, WALK_HEIGHT, 2.1],
  [2.14, 0.17, 2.15],
  [2.16, 0.018, 2.34],
  [2.66, 0.014, 2.9],
  [2.71, 0.003, STRIP_DEPTH],
];

const pavedBlocks = Array.from({ length: GRID_SIZE }, (_, x) =>
  Array.from({ length: GRID_SIZE }, (_cell, z) => !zoneAt(blockCenter(x), blockCenter(z))),
);

/** Match the slab, rounded corners and lowered crossings of the rendered block. */
export function sidewalkHeight(x: number, z: number) {
  const gx = Math.round((x - blockCenter(0)) / PITCH);
  const gz = Math.round((z - blockCenter(0)) / PITCH);

  if (!pavedBlocks[gx]?.[gz]) {
    return 0;
  }

  const dx = Math.abs(x - blockCenter(gx));
  const dz = Math.abs(z - blockCenter(gz));
  const along = Math.min(dx, dz);
  const edge = Math.max(dx, dz) - INNER_EDGE;

  if (edge <= 0) {
    return WALK_HEIGHT;
  }

  const out = along > INNER_EDGE ? Math.hypot(edge, along - INNER_EDGE) : edge;

  if (out >= STRIP_DEPTH) {
    return 0;
  }

  const distance = Math.abs(along - CROSSING_CENTER) - CROSSING_WIDTH / 2;
  const cut = THREE.MathUtils.clamp(1 - distance / (along < CROSSING_CENTER ? 0.65 : 0.7), 0, 1);

  for (let i = 1; i < profile.length; i++) {
    const [end, height] = profile[i];

    if (out > end) {
      continue;
    }

    const [start, previous] = profile[i - 1];
    const high = start === 0 ? previous : previous - cut * Math.max(0, previous - 0.035);
    const low = height - cut * Math.max(0, height - 0.035);

    return THREE.MathUtils.lerp(high, low, (out - start) / (end - start));
  }

  return 0;
}

const [[wheelX, , wheelZ]] = wheelPositions(CAR_SPECS.taxi);

export function wheelSupport(x: number, z: number, yaw: number, support: THREE.Vector3) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const frontX = sin * wheelZ;
  const frontZ = cos * wheelZ;
  const sideX = cos * Math.abs(wheelX);
  const sideZ = -sin * Math.abs(wheelX);
  const a = sidewalkHeight(x + frontX + sideX, z + frontZ + sideZ);
  const b = sidewalkHeight(x + frontX - sideX, z + frontZ - sideZ);
  const c = sidewalkHeight(x - frontX + sideX, z - frontZ + sideZ);
  const d = sidewalkHeight(x - frontX - sideX, z - frontZ - sideZ);

  // Pitch, suspension height and roll in local vehicle coordinates.
  return support.set(
    Math.atan2(c + d - a - b, 4 * wheelZ),
    (a + b + c + d) / 4,
    Math.atan2(a + c - b - d, 4 * Math.abs(wheelX)),
  );
}

export function sidewalkGeometry() {
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const halfWidth = CROSSING_WIDTH / 2;

  const stations = [
    CROSSING_CENTER - halfWidth - 0.65,
    CROSSING_CENTER - halfWidth,
    CROSSING_CENTER + halfWidth,
    INNER_EDGE,
    ...Array.from({ length: 5 }, (_, i) => INNER_EDGE + (corner * (i + 1)) / 5),
  ];

  const path = [...stations.map((x) => -x).toReversed(), ...stations];

  for (const x of path) {
    const angle = ((Math.max(0, Math.abs(x) - INNER_EDGE) / corner) * Math.sign(x) * Math.PI) / 4;
    const ramp = Math.abs(Math.abs(x) - CROSSING_CENTER) <= halfWidth + 0.001;

    for (const [out, height, v] of profile) {
      const drop = ramp && out > 0 ? Math.max(0, height - 0.035) : 0;
      positions.push(
        THREE.MathUtils.clamp(x, -INNER_EDGE, INNER_EDGE) + Math.sin(angle) * out,
        height - drop,
        -INNER_EDGE - Math.cos(angle) * out,
      );
      uv.push((x + HALF_STRIP) / (2 * HALF_STRIP), 1 - v / STRIP_DEPTH);
    }
  }

  const stride = profile.length;

  for (let i = 0; i < path.length - 1; i++) {
    for (let j = 0; j < stride - 1; j++) {
      const a = i * stride + j;
      const b = a + stride;

      // The inside edge converges to a single point around each corner.
      if (j > 0 || (path[i] >= -INNER_EDGE && path[i + 1] <= INNER_EDGE)) {
        indices.push(a, b, a + 1);
      }

      indices.push(b, b + 1, a + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return geometry;
}
