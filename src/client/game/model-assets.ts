import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import type { CarKind } from "./car-geometry";
import { CAR_ORIGIN_HEIGHT } from "../../shared/vehicle";

// Public assets keep readable filenames, so bump this when Blender output changes. This also
// invalidates drei's in-memory GLTF cache during development instead of showing stale geometry.
const ASSET_REVISION = "coastal-fleet-6";

const versioned = (path: string) => `${path}?v=${ASSET_REVISION}`;

const VEHICLE_URLS: Record<CarKind, string> = {
  taxi: versioned("/models/vehicles/taxi.glb"),
  sedan: versioned("/models/vehicles/sedan.glb"),
  van: versioned("/models/vehicles/van.glb"),
  hatch: versioned("/models/vehicles/hatch.glb"),
  sports: versioned("/models/vehicles/sports.glb"),
};

const STREET_PROPS_URL = versioned("/models/street-props.glb");

const bakedGeometry = new WeakMap<THREE.Mesh, THREE.BufferGeometry>();

const localGeometry = new WeakMap<THREE.Mesh, THREE.BufferGeometry>();

function mesh(nodes: Record<string, THREE.Object3D>, name: string) {
  const object = nodes[name];

  if (!(object instanceof THREE.Mesh)) {
    throw new TypeError(`Missing mesh node "${name}" in Blender asset`);
  }

  object.updateWorldMatrix(true, false);

  // SAFETY: GLTF nodes are runtime Mesh instances with BufferGeometry and Material fields.
  return object as THREE.Mesh;
}

/** Bake a Blender node into the asset root; repeated callers share the resulting buffer. */
function geometry(
  nodes: Record<string, THREE.Object3D>,
  name: string,
  keepTranslation = true,
): THREE.BufferGeometry {
  const object = mesh(nodes, name);
  const cache = keepTranslation ? bakedGeometry : localGeometry;
  const cached = cache.get(object);

  if (cached) {
    return cached;
  }

  const transform = object.matrixWorld.clone();

  if (!keepTranslation) {
    transform.setPosition(0, 0, 0);
  }

  const result = object.geometry.clone().applyMatrix4(transform);
  result.computeBoundingBox();
  result.computeBoundingSphere();
  cache.set(object, result);

  return result;
}

type VehicleAsset = {
  driver?: THREE.BufferGeometry;
  body: THREE.BufferGeometry;
  bright: THREE.BufferGeometry;
  hubs: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  headlights: THREE.BufferGeometry;
  taillights: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  topper: THREE.BufferGeometry;
  fleetTrim: THREE.BufferGeometry;
};

export function useVehicleAsset(kind: CarKind): VehicleAsset {
  const { nodes } = useGLTF(VEHICLE_URLS[kind]);

  return useMemo(
    () => ({
      driver: kind === "taxi" ? geometry(nodes, "taxi_driver") : undefined,
      body: geometry(nodes, `${kind}_body`),
      bright: geometry(nodes, `${kind}_bright`),
      hubs: geometry(nodes, `${kind}_hubs`),
      glass: geometry(nodes, `${kind}_glass`),
      trim: geometry(nodes, `${kind}_trim`),
      headlights: geometry(nodes, `${kind}_headlights`),
      taillights: geometry(nodes, `${kind}_taillights`),
      wheel: geometry(nodes, `${kind}_front_left_tyre`, false),
      rim: geometry(nodes, `${kind}_front_left_rim`, false),
      topper: geometry(nodes, `${kind}_topper`),
      fleetTrim: geometry(nodes, `${kind}_fleet_trim`),
    }),
    [kind, nodes],
  );
}

const elevated = (source: THREE.BufferGeometry) => {
  const clone = source.clone();
  clone.translate(0, CAR_ORIGIN_HEIGHT, 0);

  return clone;
};

export function makeFleetGeometry(asset: VehicleAsset) {
  return {
    painted: elevated(asset.body),
    hubs: elevated(asset.hubs),
    glass: elevated(asset.glass),
    trim: elevated(asset.fleetTrim),
    headlights: elevated(asset.headlights),
    taillights: elevated(asset.taillights),
  };
}

interface StreetPropAssets {
  treeWood: THREE.BufferGeometry;
  treeLeaves: THREE.BufferGeometry;
  dishes: Record<"burger" | "bowl" | "donut" | "skewers", THREE.BufferGeometry>;
  hydrant: THREE.BufferGeometry;
  bin: THREE.BufferGeometry;
  bench: THREE.BufferGeometry;
  streetlightPole: THREE.BufferGeometry;
  streetlightLens: THREE.BufferGeometry;
  palmTrunk: THREE.BufferGeometry;
  palmFrond: THREE.BufferGeometry;
}

export function useStreetPropAssets(): StreetPropAssets {
  const { nodes } = useGLTF(STREET_PROPS_URL);

  return useMemo(
    () => ({
      treeWood: geometry(nodes, "prop_tree_wood"),
      treeLeaves: geometry(nodes, "prop_tree_leaves"),
      dishes: {
        burger: geometry(nodes, "prop_burger"),
        bowl: geometry(nodes, "prop_bowl"),
        donut: geometry(nodes, "prop_donut"),
        skewers: geometry(nodes, "prop_skewers"),
      },
      hydrant: geometry(nodes, "prop_hydrant_mesh"),
      bin: geometry(nodes, "prop_bin_mesh"),
      bench: geometry(nodes, "prop_bench_mesh"),
      streetlightPole: geometry(nodes, "prop_streetlight_pole"),
      streetlightLens: geometry(nodes, "prop_streetlight_lens"),
      palmTrunk: geometry(nodes, "prop_palm_trunk", false),
      palmFrond: geometry(nodes, "prop_palm_frond", false),
    }),
    [nodes],
  );
}

for (const url of Object.values(VEHICLE_URLS)) {
  useGLTF.preload(url);
}

useGLTF.preload(STREET_PROPS_URL);
