import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { test } from "vitest";

async function loadModel(path: string) {
  const file = await readFile(new URL(`../../public/models/${path}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, "");

  return scene;
}

function assertShaded(scene: THREE.Group, name: string) {
  const object = scene.getObjectByName(name);
  assert.ok(object instanceof THREE.Mesh, name);
  const geometry: unknown = object.geometry;
  assert.ok(geometry instanceof THREE.BufferGeometry, name);
  assert.ok(geometry.hasAttribute("color"), `${name} lost its baked color attribute`);
}

test.each(["taxi", "sedan", "van", "hatch", "sports"])(
  "%s loads with separate driving and traffic meshes",
  async (kind) => {
    const scene = await loadModel(`vehicles/${kind}`);
    assertShaded(scene, `${kind}_body`);
    assertShaded(scene, `${kind}_bright`);

    if (kind === "taxi") {
      assertShaded(scene, "taxi_driver");
    }

    for (const part of [
      "glass",
      "trim",
      "headlights",
      "taillights",
      "front_left_tyre",
      "front_left_rim",
      "topper",
      "fleet_trim",
      "hubs",
    ]) {
      assert.ok(scene.getObjectByName(`${kind}_${part}`) instanceof THREE.Mesh, part);
    }
  },
);

test("the street kit keeps separately instanced props and their baked palettes", async () => {
  const scene = await loadModel("street-props");

  for (const name of ["prop_tree_wood", "prop_streetlight_pole", "prop_streetlight_lens"]) {
    assert.ok(scene.getObjectByName(name) instanceof THREE.Mesh, name);
  }

  for (const part of [
    "tree_leaves",
    "palm_frond",
    "palm_trunk",
    "burger",
    "donut",
    "bowl",
    "skewers",
    "hydrant_mesh",
    "bin_mesh",
    "bench_mesh",
  ]) {
    assertShaded(scene, `prop_${part}`);
  }
});
