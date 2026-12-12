/** Deterministic exporter for the coastal world kit.
 *
 * This is the canonical editable recipe for the checked-in GLBs. It runs without
 * a renderer, keeping local and headless rebuilds reproducible.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

/** @typedef {[number, number, number]} Vector */
/** @typedef {THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>} WorldMesh */
/** @typedef {[number, string]} MaterialPlacement */

// GLTFExporter only needs the asynchronous Blob-to-ArrayBuffer FileReader operation in Node.
Object.defineProperty(globalThis, "FileReader", {
  value: class {
    /** @type {ArrayBuffer | null} */
    result = null;
    /** @type {(() => void) | undefined} */
    onloadend;
    /** @param {Blob} blob */
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend?.();
    }
  },
  configurable: true,
  writable: true,
});

/** @param {MaterialPlacement[]} positions */
function materialPositions(positions) {
  return positions;
}

const ROOT = resolve(import.meta.dirname, "../..");

const OUT = resolve(ROOT, "public/models/world");

await mkdir(OUT, { recursive: true });

const colors = {
  wood: 0x612111,
  cream: 0xfac466,
  coral: 0xf0212e,
  teal: 0x087f85,
  gold: 0xf27a0a,
  navy: 0x09151f,
  pale: 0xb89a6b,
  green: 0x20612f,
  glass: 0x1aa6aa,
};

const materials = Object.fromEntries(
  Object.entries(colors).map(([name, color]) => [
    name,
    new THREE.MeshStandardMaterial({
      color,
      roughness: name === "glass" ? 0.22 : 0.78,
      metalness: name === "gold" ? 0.35 : 0,
    }),
  ]),
);

/**
 * @param {WorldMesh[]} list
 * @param {THREE.BufferGeometry} geometry
 * @param {string} material
 * @param {Vector} position
 * @param {Vector} rotation
 * @param {Vector} scale
 */
function add(
  list,
  geometry,
  material,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
) {
  const mesh = new THREE.Mesh(geometry, materials[material]);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.updateMatrix();
  list.push(mesh);

  return mesh;
}

/** @param {WorldMesh[]} list
 * @param {string} material
 * @param {Vector} position
 * @param {Vector} size
 */
function box(list, material, position, size) {
  return add(list, new THREE.BoxGeometry(...size), material, position);
}

/** @param {WorldMesh[]} list
 * @param {string} material
 * @param {Vector} position
 * @param {number} radius
 * @param {number} height
 * @param {number} segments
 * @param {number} top
 */
function cylinder(list, material, position, radius, height, segments = 12, top = radius) {
  return add(list, new THREE.CylinderGeometry(top, radius, height, segments), material, position);
}

/** @param {WorldMesh[]} list
 * @param {string} material
 * @param {Vector} position
 * @param {Vector} scale
 */
function sphere(list, material, position, scale) {
  return add(list, new THREE.SphereGeometry(1, 16, 8), material, position, [0, 0, 0], scale);
}

/** @param {WorldMesh[]} list
 * @param {string} material
 * @param {Vector} position
 * @param {number} radius
 * @param {number} height
 */
function cone(list, material, position, radius, height) {
  return add(
    list,
    new THREE.ConeGeometry(1, height, 16),
    material,
    position,
    [0, 0, 0],
    [radius, 1, radius],
  );
}

/** @param {WorldMesh[]} list
 * @param {string} material
 * @param {Vector} start
 * @param {Vector} end
 * @param {number} radius
 * @param {number} segments
 */
function beam(list, material, start, end, radius, segments = 10) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const delta = b.clone().sub(a);

  const mesh = cylinder(
    list,
    material,
    a.clone().add(b).multiplyScalar(0.5).toArray(),
    radius,
    delta.length(),
    segments,
  );

  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.updateMatrix();

  return mesh;
}

/** @param {WorldMesh[]} list */
function mergedScene(list) {
  /** @type {Map<string, THREE.BufferGeometry[]>} */
  const byMaterial = new Map();

  for (const mesh of list) {
    const material = Object.entries(materials).find(([, value]) => value === mesh.material)?.[0];

    if (material === undefined) {
      throw new Error("World mesh uses an unknown material");
    }

    const geometries = byMaterial.get(material) ?? [];
    geometries.push(mesh.geometry.clone().applyMatrix4(mesh.matrix));
    byMaterial.set(material, geometries);
  }

  const scene = new THREE.Scene();

  for (const [name, geometries] of byMaterial) {
    const geometry = mergeGeometries(geometries, false);

    if (!geometry) {
      throw new Error(`Could not merge world geometry for ${name}`);
    }

    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, materials[name]);
    mesh.name = name;
    scene.add(mesh);
  }

  return scene;
}

/** @param {string} name
 * @param {WorldMesh[]} list
 */
async function exportModel(name, list) {
  const exporter = new GLTFExporter();

  const result = await exporter.parseAsync(mergedScene(list), { binary: true });

  if (!(result instanceof ArrayBuffer)) {
    throw new TypeError("The binary world exporter must return an ArrayBuffer");
  }

  await writeFile(resolve(OUT, `${name}.glb`), Buffer.from(result));
}

/** @type {WorldMesh[]} */
const market = [];

for (const [x, material] of materialPositions([
  [-7.5, "coral"],
  [0, "teal"],
  [7.5, "gold"],
])) {
  box(market, "wood", [x, 1.15, 0], [6.4, 0.38, 3.4]);
  box(market, "wood", [x, 0.49, 0], [6.1, 0.98, 3.05]);

  for (let column = -4; column <= 4; column++) {
    box(
      market,
      column % 2 ? "cream" : material,
      [x + column * 0.7, 0.5, -1.55],
      [0.68, 0.86, 0.08],
    );
  }

  for (const offset of [-2, 0, 2]) {
    box(market, "cream", [x + offset, 1.44, -0.75], [1.82, 0.22, 1.1]);

    for (const dx of [-0.52, 0, 0.52]) {
      add(
        market,
        new THREE.SphereGeometry(0.3, 7, 4),
        offset < 0 ? "coral" : offset > 0 ? "green" : "gold",
        [x + offset + dx, 1.74, -0.8],
      );
    }
  }

  box(market, "wood", [x, 2.55, 1.25], [6.4, 2.8, 0.28]);
  box(market, material, [x, 4.1, 1.05], [6.8, 0.34, 2.9]);

  for (let column = -5; column <= 5; column++) {
    const cloth = column % 2 ? material : "cream";
    const center = x + column * 0.61;
    add(market, new THREE.BoxGeometry(0.61, 0.16, 1.6), cloth, [center, 3.76, -1], [-0.41, 0, 0]);
    box(market, cloth, [center, 3.28, -1.71], [0.61, 0.4, 0.12]);
  }

  for (const side of [-2.6, 2.6]) {
    beam(market, material, [x + side, 1.3, 1], [x + side, 4.15, 1], 0.12);
    beam(market, material, [x + side, 1.3, -1.0], [x + side, 3.5, -1.0], 0.12);
  }
}

for (const [x, material] of materialPositions([
  [-7.5, "coral"],
  [7.5, "teal"],
])) {
  cylinder(market, "navy", [x, 2.2, -2.15], 0.09, 4.4);

  for (let panel = 0; panel < 12; panel++) {
    const start = (panel * Math.PI) / 6;
    const shade = panel % 2 ? "cream" : material;
    add(market, new THREE.ConeGeometry(2.65, 0.72, 3, 1, true, start, Math.PI / 6), shade, [
      x,
      4.52,
      -2.15,
    ]);
    add(
      market,
      new THREE.CylinderGeometry(2.65, 2.65, 0.2, 3, 1, true, start, Math.PI / 6),
      shade,
      [x, 4.06, -2.15],
    );
  }

  cylinder(market, "gold", [x, 4.92, -2.15], 0.14, 0.24);

  for (const angle of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
    beam(
      market,
      "cream",
      [x, 4.5, -2.15],
      [x + Math.cos(angle) * 2.2, 4.18, -2.15 + Math.sin(angle) * 2.2],
      0.055,
    );
  }
}

for (const [x, z] of [
  [-10.8, -0.55],
  [10.8, -0.55],
  [-9.8, 1.15],
  [9.8, 1.15],
]) {
  box(market, "wood", [x, 0.55, z], [1, 1, 1]);

  for (const y of [0.15, 0.5, 0.85]) {
    box(market, "gold", [x, y, z], [1.1, 0.24, 1.1]);
  }
}

box(market, "wood", [0, 0.75, -2], [3.4, 0.38, 1.4]);

for (const x of [-1.3, 1.3]) {
  box(market, "wood", [x, 0.29, -2], [0.24, 0.58, 1.3]);
}

sphere(market, "teal", [0, 1.75, -2], [1.45, 0.55, 0.42]);

sphere(market, "cream", [0.85, 1.87, -2.34], [0.14, 0.08, 0.08]);

beam(market, "coral", [-1.25, 1.75, -2], [-2.1, 1.15, -2], 0.16);

beam(market, "coral", [-1.25, 1.75, -2], [-2.1, 2.35, -2], 0.16);

for (const [x, material] of materialPositions([
  [-1.0, "coral"],
  [0, "gold"],
  [1.0, "teal"],
])) {
  sphere(market, material, [x, 1.12, -2.0], [0.28, 0.28, 0.28]);
}

await exportModel("market", market);

/** @type {WorldMesh[]} */
const harbor = [];

const boatZ = -7;

box(harbor, "wood", [0, 0.35, 0], [26, 0.7, 10]);

for (let x = -12; x <= 12; x += 3) {
  box(harbor, "pale", [x, 0.78, 0], [2.55, 0.12, 9.8]);
}

for (const x of [-11.5, 11.5]) {
  cylinder(harbor, "navy", [x, 1.8, -3.8], 0.3, 3.1);
  cylinder(harbor, "gold", [x, 3.38, -3.8], 0.48, 0.18);
}

const boatPartsStart = harbor.length;

// Flared gunwales, a flat working deck and a contrasting waterline.
for (const [height, material] of materialPositions([
  [1.45, "navy"],
  [2.18, "coral"],
  [2.44, "cream"],
])) {
  const hull = new THREE.CylinderGeometry(1, height < 2 ? 0.68 : 0.97, height < 2 ? 1.2 : 0.26, 12);
  add(harbor, hull, material, [3.5, height, boatZ + 0.2], [0, 0, 0], [6.65, 1, 2.18]);
}

for (const x of [0, 2, 4, 6]) {
  add(harbor, new THREE.TorusGeometry(0.44, 0.15, 6, 12), "navy", [x, 2.22, boatZ - 2]);
}

box(harbor, "cream", [3.8, 3.55, boatZ + 0.25], [3.6, 1.9, 3.2]);

box(harbor, "coral", [3.8, 4.58, boatZ + 0.25], [4.05, 0.24, 3.55]);

box(harbor, "glass", [3.8, 4.05, boatZ + 1.88], [2.6, 0.85, 0.08]);

for (const x of [3.32, 4.28]) {
  box(harbor, "cream", [x, 4.05, boatZ - 1.46], [0.1, 0.88, 0.1]);
}

cylinder(harbor, "navy", [4.95, 5.15, boatZ], 0.33, 1.1);

cylinder(harbor, "coral", [4.95, 5.65, boatZ], 0.38, 0.26);

box(harbor, "glass", [3.8, 4.05, boatZ - 1.4], [2.6, 0.85, 0.08]);

box(harbor, "glass", [1.98, 3.85, boatZ + 0.25], [0.08, 0.8, 1.25]);

box(harbor, "glass", [5.62, 3.85, boatZ + 0.25], [0.08, 0.8, 1.25]);

beam(harbor, "gold", [3.5, 4.4, boatZ + 0.2], [3.5, 10.3, boatZ + 0.2], 0.12);

beam(harbor, "gold", [3.5, 8.2, boatZ + 0.2], [0.8, 8.2, boatZ + 0.2], 0.09);

box(harbor, "coral", [2.4, 9.58, boatZ + 0.2], [2.2, 1.1, 0.08]);

beam(harbor, "cream", [0.8, 8.2, boatZ + 0.2], [3.5, 5, boatZ + 0.2], 0.055);

beam(harbor, "cream", [3.5, 8.2, boatZ + 0.2], [8.5, 2.56, boatZ + 0.2], 0.055);

for (const side of [-1, 1]) {
  const z = boatZ + 0.2 + side * 1.38;

  const rail = [
    [-1, 2.55],
    [0.85, 2.97],
    [6.6, 2.97],
    [8.15, 2.55],
  ];

  for (const x of [0.85, 6.6]) {
    cylinder(harbor, "cream", [x, 2.75, z], 0.055, 0.45, 6);
  }

  for (let i = 1; i < rail.length; i++) {
    beam(
      harbor,
      "cream",
      [rail[i - 1][0], rail[i - 1][1], z],
      [rail[i][0], rail[i][1], z],
      0.065,
      6,
    );
  }

  add(harbor, new THREE.TorusGeometry(0.33, 0.095, 6, 14), "coral", [
    3.82,
    3.17,
    boatZ + 0.25 + side * 1.68,
  ]);
}

// Lower the entire boat together so the hull sits in the water beside the raised dock.
for (const part of harbor.slice(boatPartsStart)) {
  part.position.y -= 1.6;
  part.updateMatrix();
}

for (const [x, material] of materialPositions([
  [-8, "teal"],
  [-5.4, "coral"],
  [-2.8, "gold"],
])) {
  box(harbor, material, [x, 2.2, 2.5], [2.3, 2.7, 3.3]);

  for (const y of [1.2, 2, 2.8, 3.2]) {
    box(harbor, "navy", [x, y, 0.82], [1.9, 0.055, 0.06]);
  }
}

for (const x of [-9, -6, -3, 9]) {
  box(harbor, "gold", [x, 1.45, -2.5], [1.4, 1.4, 1.4]);

  for (const dx of [-0.46, 0.46]) {
    box(harbor, "wood", [x + dx, 1.45, -2.5], [0.14, 1.45, 1.45]);
  }
}

await exportModel("harbor", harbor);

/** @type {WorldMesh[]} */
const plaza = [];

box(plaza, "pale", [0, 0.25, 0], [20, 0.5, 12]);

for (const x of [-6.5, 0, 6.5]) {
  box(plaza, "wood", [x, 1, -2], [4.2, 0.3, 0.85]);

  for (const y of [1.36, 1.82, 2.28]) {
    box(plaza, "wood", [x, y, -2.35], [4.2, 0.37, 0.22]);
  }

  for (const lx of [x - 1.45, x + 1.45]) {
    beam(plaza, "navy", [lx, 0.8, -2], [lx, 0.25, -2], 0.12);
    box(plaza, "navy", [lx, 1.65, -2.49], [0.16, 1.65, 0.15]);
  }
}

for (const x of [-7.5, 7.5]) {
  cylinder(plaza, "teal", [x, 0.9, 2], 1.4, 1.8, 12, 1.15);
  cylinder(plaza, "cream", [x, 1.76, 2], 1.3, 0.22);

  for (const side of [-1, 1]) {
    sphere(plaza, "green", [x + side * 0.65, 2.3, 2.45], [0.65, 0.72, 0.69]);
  }

  sphere(plaza, "green", [x, 2.6, 2], [1.1, 1.25, 1.1]);
}

for (const x of [-3.8, 3.8]) {
  cylinder(plaza, "navy", [x, 3.4, 2], 0.12, 6.8);
  sphere(plaza, "gold", [x, 7, 2], [0.42, 0.42, 0.42]);
  cone(plaza, "navy", [x, 7.55, 2], 0.72, 0.55);
  cylinder(plaza, "navy", [x, 0.92, 2], 0.35, 0.95, 8, 0.22);
}

for (const x of [-1.45, 1.45]) {
  box(plaza, "navy", [x, 1.55, 2.45], [0.17, 2.2, 0.17]);
}

box(plaza, "coral", [0, 3.2, 2.45], [3.8, 1.7, 0.2]);

box(plaza, "navy", [0, 4.1, 2.45], [4.25, 0.19, 0.58]);

for (const side of [-1, 1]) {
  const z = 2.45 + side * 0.115;

  for (const offset of [-1, 0, 1]) {
    for (const sign of [-1, 1]) {
      beam(
        plaza,
        "cream",
        [offset + 0.32 * side, 3.2 + 0.43 * sign, z],
        [offset - 0.22 * side, 3.2, z],
        0.13,
        6,
      );
    }
  }
}

await exportModel("plaza", plaza);
