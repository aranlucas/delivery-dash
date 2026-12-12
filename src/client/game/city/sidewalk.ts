import * as THREE from "three";
import { BLOCK_SIZE, PITCH } from "../../../shared/city";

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
