import { useFrame } from "@react-three/fiber";
import { ownPose } from "../driving-state";
import { PhysicsWorld, createStreetProp } from "../street-physics";
import type { RigidBody, World } from "@dimforge/rapier3d-compat";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import {
  BLOCK_SIZE,
  GRID_SIZE,
  ROAD_WIDTH,
  WORLD_HALF,
  blockCenter,
  zoneAt,
  nearExpressway,
  roadCenter,
  type City as CityData,
  type Pos2,
} from "../../../shared/city";
import { mulberry32 } from "../../../shared/rng";
import { CROSSING_CENTER, CROSSING_WIDTH, WALK_HEIGHT } from "./sidewalk";
import { makeFestivalBanner, makeStreetSigns } from "../textures";
import { useStreetPropAssets } from "../model-assets";
import { PROP_DRAW_DISTANCE, TREE_DRAW_DISTANCE, useInstances, type Instance } from "./instances";
import { InstanceBatch } from "./instance-batch";

interface PalmTreesProps {
  city: CityData;
  seed: number;
}

export function PalmTrees({ city, seed }: PalmTreesProps) {
  const { palmTrunk, palmFrond } = useStreetPropAssets();

  const { trunks: trunkInstances, fronds: frondInstances } = useMemo(() => {
    const rng = mulberry32(seed ^ 0xc0a57);
    const trunks: Instance[] = [];
    const fronds: Instance[] = [];

    const spots: Pos2[] = [];

    for (const [x, z] of city.parks) {
      for (let i = 0; i < 3; i++) {
        const dx = (rng() - 0.5) * 23;
        const dz = (rng() - 0.5) * 23;

        if (Math.abs(Math.abs(dx) - Math.abs(dz)) > 4) {
          spots.push([x + dx, z + dz]);
        }
      }
    }

    for (let i = 0; i < GRID_SIZE; i++) {
      spots.push([blockCenter(i), -WORLD_HALF + ROAD_WIDTH + 2.2]);

      if (i % 2 === 0) {
        spots.push([WORLD_HALF - ROAD_WIDTH - 2.2, blockCenter(i)]);
      }

      for (let j = 0; j < GRID_SIZE; j++) {
        if (i >= 4 && j <= 15 && i <= GRID_SIZE - 3 && j >= 2) {
          continue;
        }

        const corner = BLOCK_SIZE / 2 - 2.1;
        const side = (i + j) % 2 === 0 ? 1 : -1;
        spots.push([blockCenter(i) + corner * side, blockCenter(j) - (corner - 1.8) * side]);
      }
    }

    for (const [x, z] of spots) {
      if (zoneAt(x, z, 2) || nearExpressway(city, x, z, 3)) {
        continue;
      }

      const h = 8.2 + rng() * 4.7;
      trunks.push({
        pos: [x, h / 2, z],
        scale: [1.35, h / 7, 1.35],
        rotY: rng(),
      });

      for (let f = 0; f < 15; f++) {
        const yaw = (f / 15) * Math.PI * 2 + rng() * 0.2;
        fronds.push({
          pos: [x, h, z],
          scale: [0.88 + rng() * 0.2, 0.85 + rng() * 0.15, 0.9 + rng() * 0.16],
          rotY: yaw,
          rotX: [-0.56, -0.12, 0.24][f % 3],
          color: ["#bfd444", "#689524", "#397429"][f % 3],
        });
      }
    }

    return { trunks, fronds };
  }, [city, seed]);

  return (
    <>
      <InstanceBatch
        items={trunkInstances}
        geometry={palmTrunk}
        drawDistance={TREE_DRAW_DISTANCE}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors color="#8e542d" roughness={0.96} />
      </InstanceBatch>
      <InstanceBatch
        items={frondInstances}
        geometry={palmFrond}
        drawDistance={TREE_DRAW_DISTANCE}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors roughness={0.88} flatShading side={THREE.DoubleSide} />
      </InstanceBatch>
    </>
  );
}

interface GreeneryProps {
  city: CityData;
  seed: number;
}

export function Greenery({ city, seed }: GreeneryProps) {
  const { treeWood, treeLeaves } = useStreetPropAssets();

  const { trunks: trunkInstances, canopies: canopyInstances } = useMemo(() => {
    const rng = mulberry32(seed ^ 0x7ee5);
    const trunks: Instance[] = [];
    const canopies: Instance[] = [];

    const put = (x: number, z: number) => {
      if (zoneAt(x, z, 2) || nearExpressway(city, x, z, 2.5)) {
        return;
      }

      const h = 3.3 + rng() * 2.1;
      const width = h * (0.71 + rng() * 0.42);
      const instance: Instance = { pos: [x, 0.2, z], scale: [width, h, width], rotY: x + z };
      trunks.push(instance);
      canopies.push({ ...instance, color: h > 4 ? "#7db536" : "#4d9a46" });
    };

    for (const [px, pz] of city.parks) {
      for (let n = 0; n < 8; n++) {
        const dx = (rng() - 0.5) * (BLOCK_SIZE - 8);
        const dz = (rng() - 0.5) * (BLOCK_SIZE - 8);

        if (Math.abs(Math.abs(dx) - Math.abs(dz)) > 4) {
          put(px + dx, pz + dz);
        }
      }
    }

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        if (rng() < 0.55) {
          put(
            blockCenter(gx) + (rng() < 0.5 ? -1 : 1) * (BLOCK_SIZE / 2 + 1.2),
            blockCenter(gz) + (rng() - 0.5) * BLOCK_SIZE * 0.8,
          );
        }
      }
    }

    return { trunks, canopies };
  }, [city, seed]);

  return (
    <>
      <InstanceBatch
        items={trunkInstances}
        geometry={treeWood}
        drawDistance={TREE_DRAW_DISTANCE}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#5d4630" roughness={1} />
      </InstanceBatch>
      <InstanceBatch
        items={canopyInstances}
        geometry={treeLeaves}
        drawDistance={TREE_DRAW_DISTANCE}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors roughness={0.9} />
      </InstanceBatch>
    </>
  );
}

interface StreetLightsProps {
  city: CityData;
}

export function StreetLights({ city }: StreetLightsProps) {
  const { streetlightPole: poleGeometry, streetlightLens: lensGeometry } = useStreetPropAssets();

  const banner = useMemo(() => makeFestivalBanner(), []);
  useEffect(() => () => banner.dispose(), [banner]);

  const { poles: poleInstances, flags: bannerInstances } = useMemo(() => {
    const flags: Instance[] = [];
    const poles: Instance[] = [];

    const put = (x: number, z: number, yaw: number) => {
      if (zoneAt(x, z, 2) || nearExpressway(city, x, z, 1)) {
        return;
      }

      flags.push({
        pos: [x + Math.sin(yaw) * 0.66, 4, z + Math.cos(yaw) * 0.66],
        rotY: yaw - Math.PI / 2,
      });
      poles.push({ pos: [x, 0, z], rotY: yaw });
    };

    for (let i = 0; i < GRID_SIZE; i++) {
      const c = roadCenter(i);

      for (let d = -WORLD_HALF + 20; d < WORLD_HALF - 10; d += 55) {
        // on the sidewalk slab (which extends 1.5 into the road), not on the asphalt
        const side = (Math.round(d / 55) % 2 === 0 ? 1 : -1) * (ROAD_WIDTH / 2 + 1.2);
        put(c + side, d, side > 0 ? -Math.PI / 2 : Math.PI / 2);
        put(d, c + side, side > 0 ? Math.PI : 0);
      }
    }

    return { poles, flags };
  }, [city]);

  return (
    <>
      <InstanceBatch items={bannerInstances} drawDistance={235}>
        <planeGeometry args={[1.08, 2.3]} />
        <meshStandardMaterial
          map={banner}
          side={THREE.DoubleSide}
          emissiveMap={banner}
          emissive="#fff0cf"
          emissiveIntensity={0.34}
        />
      </InstanceBatch>
      <InstanceBatch
        items={poleInstances}
        geometry={poleGeometry}
        drawDistance={PROP_DRAW_DISTANCE}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#3a3f46" metalness={0.6} roughness={0.5} />
      </InstanceBatch>
      <InstanceBatch
        items={poleInstances}
        geometry={lensGeometry}
        drawDistance={PROP_DRAW_DISTANCE}
      >
        <meshStandardMaterial color="#ffe9bd" emissive="#ffdf9e" emissiveIntensity={2.4} />
      </InstanceBatch>
    </>
  );
}

const signalOffset = ROAD_WIDTH / 2 + 1.1;

/** Readable from either approach. Each face selects a row in one sign atlas. */
function StreetSigns() {
  const mesh = useRef<THREE.InstancedMesh>(null);

  const signs = useMemo(() => {
    const items: Instance[] = [];
    const rows: number[] = [];

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const x = roadCenter(gx);
        const z = roadCenter(gz);

        if (zoneAt(x, z, 8)) {
          continue;
        }

        for (const side of [-1, 1]) {
          const px = x + side * signalOffset;
          const pz = z - side * signalOffset;
          items.push(
            {
              pos: [px - side * 1.12, 4.18, pz - side * 0.12],
              rotY: side > 0 ? Math.PI : 0,
            },
            {
              pos: [px + side * 0.12, 3.42, pz + side * 1.12],
              rotY: (side * Math.PI) / 2,
            },
          );
          rows.push(gz, GRID_SIZE + gx);
        }
      }
    }

    const geometry = new THREE.PlaneGeometry(3.35, 0.68);
    geometry.setAttribute(
      "streetRow",
      new THREE.InstancedBufferAttribute(new Float32Array(rows), 1),
    );
    const map = makeStreetSigns();
    const material = new THREE.MeshBasicMaterial({ map });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float streetRow;")
        .replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>
    vMapUv.y=1.0-(streetRow+1.0-vMapUv.y)/${(GRID_SIZE * 2).toFixed(1)};`,
        );
    };

    return { geometry, material, items, map };
  }, []);

  useEffect(
    () => () => {
      signs.material.dispose();
      signs.map.dispose();
      signs.geometry.dispose();
    },
    [signs],
  );
  useInstances(mesh, signs.items);

  return <instancedMesh ref={mesh} args={[signs.geometry, signs.material, signs.items.length]} />;
}

/** Signals face the traffic they hold: one head per axis, lit green for through traffic. */
export function TrafficSignals() {
  const {
    poles: poleInstances,
    heads: headInstances,
    green: greenInstances,
    red: redInstances,
    dark: darkInstances,
  } = useMemo(() => {
    const poles: Instance[] = [];
    const heads: Instance[] = [];
    const green: Instance[] = [];
    const red: Instance[] = [];
    const dark: Instance[] = [];

    const edge = signalOffset;
    const LAMP_Y = { red: 6.15, amber: 5.6, green: 5.05 };

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const x = roadCenter(gx);
        const z = roadCenter(gz);

        if (zoneAt(x, z, 8)) {
          continue;
        }

        for (const [sx, sz, goes] of [
          [1, -1, true],
          [-1, 1, false],
        ] as const) {
          const px = x + sx * edge;
          const pz = z + sz * edge;

          poles.push({ pos: [px, 2.7, pz], scale: [0.18, 5.4, 0.18] });
          const yaw = Math.atan2(-sx, -sz);
          heads.push({ pos: [px, LAMP_Y.amber, pz], rotY: yaw, scale: [0.72, 1.82, 0.56] });

          // Lenses sit proud of the housing, on the face turned toward the junction.
          const lx = px - sx * 0.22;
          const lz = pz - sz * 0.22;

          for (const height of Object.values(LAMP_Y)) {
            heads.push({
              pos: [lx, height + 0.25, lz],
              rotY: yaw,
              scale: [0.68, 0.065, 0.64],
            });
          }

          (goes ? green : red).push({
            pos: [lx, goes ? LAMP_Y.green : LAMP_Y.red, lz],
            scale: 0.23,
          });
          dark.push(
            { pos: [lx, LAMP_Y.amber, lz], scale: 0.23 },
            {
              pos: [lx, goes ? LAMP_Y.red : LAMP_Y.green, lz],
              scale: 0.23,
            },
          );
        }
      }
    }

    return { poles, heads, green, red, dark };
  }, []);

  return (
    <>
      <StreetSigns />
      <InstanceBatch items={poleInstances} drawDistance={PROP_DRAW_DISTANCE}>
        <boxGeometry />
        <meshStandardMaterial color="#2c3138" metalness={0.5} roughness={0.6} />
      </InstanceBatch>
      <InstanceBatch items={headInstances} drawDistance={PROP_DRAW_DISTANCE}>
        <boxGeometry />
        <meshStandardMaterial color="#15191d" roughness={0.8} />
      </InstanceBatch>
      <InstanceBatch items={greenInstances} drawDistance={PROP_DRAW_DISTANCE}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#8bffb0" emissive="#25e06a" emissiveIntensity={2.6} />
      </InstanceBatch>
      <InstanceBatch items={redInstances} drawDistance={PROP_DRAW_DISTANCE}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#ffb0a6" emissive="#ff2d1a" emissiveIntensity={2.6} />
      </InstanceBatch>
      <InstanceBatch items={darkInstances} drawDistance={PROP_DRAW_DISTANCE}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#242a30" roughness={0.4} />
      </InstanceBatch>
    </>
  );
}

interface StreetFurnitureProps {
  city: CityData;
  seed: number;
}

type PropBody = { body: RigidBody; world: World; since: number };

/** Bodies are keyed to the original instance, independent of draw-distance packing. */
function useBreakawayProps(
  ref: RefObject<THREE.InstancedMesh | null>,
  items: Instance[],
  geometry: THREE.BufferGeometry,
) {
  const shared = useContext(PhysicsWorld);
  const packed = useInstances(ref, items, PROP_DRAW_DISTANCE, true);

  const bodiesRef = useRef(new Map<number, PropBody>());
  const transformRef = useRef<THREE.Object3D | null>(null);

  const size = useMemo(() => {
    geometry.computeBoundingBox();

    return geometry.boundingBox?.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  }, [geometry]);

  useLayoutEffect(() => {
    // A replacement city may have already freed this batch's Rapier world.
    const currentWorld = () => shared?.current;
    const bodies = bodiesRef.current;
    transformRef.current = new THREE.Object3D();

    return () => {
      for (const entry of bodies.values()) {
        if (currentWorld() === entry.world) {
          entry.world.removeRigidBody(entry.body);
        }
      }

      bodies.clear();
    };
  }, [shared, items]);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    const slots = packed.current;
    const world = shared?.current;
    const bodies = bodiesRef.current;
    const transform = transformRef.current;

    if (!world || !mesh || !slots || !size || !transform) {
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const {
        pos: [x, y, z],
        rotY = 0,
      } = items[i];

      const distance = (x - ownPose.x) ** 2 + (z - ownPose.z) ** 2;
      let entry = bodies.get(i);

      if (entry && entry.world !== world) {
        bodies.delete(i);
        entry = undefined;
      }

      if (!entry) {
        if (distance > 20 * 20) {
          continue;
        }

        entry = {
          world,
          body: createStreetProp(world, x, y, z, rotY, size.x, size.y, size.z),
          since: clock.elapsedTime,
        };
        bodies.set(i, entry);
      }

      const slot = slots[i];

      if (distance > 45 * 45 && clock.elapsedTime - entry.since > 6) {
        world.removeRigidBody(entry.body);
        bodies.delete(i);
        transform.position.set(x, y, z);
        transform.rotation.set(0, rotY, 0);
      } else {
        if (slot < 0) {
          continue;
        }

        entry.body.translation(transform.position);
        entry.body.rotation(transform.quaternion);
        transform.translateY(-size.y);
      }

      if (slot >= 0) {
        transform.updateMatrix();
        mesh.setMatrixAt(slot, transform.matrix);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  });
}

const parts = {
  post: [0.14, 2.3, 0.14],
  panel: [1.35, 0.62, 0.12],
  rail: [2.85, 0.19, 0.14],
  leg: [0.18, 1.15, 0.25],
  counter: [3, 0.9, 0.85],
  canopy: [0.5, 0.24, 1.35],
  fruit: [0.28, 0.28, 0.28],
} as const;

type Part = keyof typeof parts;

interface Pieces {
  kind: Part;
  items: Instance[];
}

function BreakableBatch({ kind, items }: Pieces) {
  const mesh = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => {
    const [x, y, z] = parts[kind];

    const piece =
      kind === "fruit" ? new THREE.IcosahedronGeometry(0.14, 1) : new THREE.BoxGeometry(x, y, z);

    return piece.translate(0, y / 2, 0);
  }, [kind]);

  useEffect(() => () => geometry.dispose(), [geometry]);
  useBreakawayProps(mesh, items, geometry);

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, items.length]} castShadow receiveShadow>
      <meshStandardMaterial roughness={0.76} />
    </instancedMesh>
  );
}

function roadsidePieces(
  x: number,
  z: number,
  yaw: number,
  kind: number,
  batches: Map<Part, Instance[]>,
) {
  function add(part: Part, along: number, up: number, color: string) {
    const list = batches.get(part) ?? [];
    list.push({
      pos: [x + along * Math.cos(yaw), WALK_HEIGHT + up, z - along * Math.sin(yaw)],
      rotY: yaw,
      color,
    });
    batches.set(part, list);
  }

  if (kind === 0) {
    add("post", 0, 0, "#476075");
    add("panel", 0, 2.3, "#ff5020");
  } else if (kind === 1) {
    for (const side of [-1, 1]) {
      add("leg", side * 1.1, 0, "#542917");
    }

    for (const h of [1.15, 1.34]) {
      add("rail", 0, h, h === 1.15 ? "#ff7219" : "#fff1bd");
    }
  } else {
    add("counter", 0, 0, "#ab4f29");

    for (const side of [-1, 1]) {
      add("post", side * 1.61, 0, "#6a3221");
    }

    for (let i = 0; i < 7; i++) {
      add("canopy", (i - 3) * 0.5, 2.3, i % 2 ? "#fff1bb" : "#ff3f25");
    }

    for (let i = 0; i < 9; i++) {
      add("fruit", (i - 4) * 0.31, 0.91, i % 3 ? "#ff8614" : "#91ce27");
    }
  }
}

/** Kerbside clutter: hydrants, bins and benches spread along the sidewalks. */
export function StreetFurniture({ city, seed }: StreetFurnitureProps) {
  const {
    hydrants: hydrantInstances,
    bins: binInstances,
    benches: benchInstances,
    batches: breakables,
  } = useMemo(() => {
    const rng = mulberry32(seed ^ 0x51de);

    const hydrants: Instance[] = [];
    const bins: Instance[] = [];
    const benches: Instance[] = [];
    const batches = new Map<Part, Instance[]>();

    const walk = BLOCK_SIZE / 2 + 0.55;
    // Leave a bench half-length plus clearance at each curb ramp.
    const limit = CROSSING_CENTER - CROSSING_WIDTH / 2 - 1.55;

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const cx = blockCenter(gx);
        const cz = blockCenter(gz);

        for (let n = 0; n < 4; n++) {
          const side = n % 2 ? 1 : -1;
          const alongEdge = (rng() * 2 - 1) * limit;

          const [x, z] =
            n < 2 ? [cx + alongEdge, cz + side * walk] : [cx + side * walk, cz + alongEdge];

          if (zoneAt(x, z, 4) || nearExpressway(city, x, z, 2)) {
            continue;
          }

          const roll = rng();

          if (roll < 0.125) {
            roadsidePieces(x, z, n < 2 ? 0 : Math.PI / 2, (gx + gz + n) % 3, batches);
          } else if (roll < 0.34) {
            hydrants.push({ pos: [x, WALK_HEIGHT, z] });
          } else if (roll < 0.68) {
            bins.push({ pos: [x, WALK_HEIGHT, z] });
          } else {
            benches.push({
              pos: [x, WALK_HEIGHT, z],
              rotY: (n < 2 ? 0 : Math.PI / 2) + (side > 0 ? Math.PI : 0),
            });
          }
        }
      }
    }

    return { hydrants, bins, benches, batches };
  }, [city, seed]);

  const {
    hydrant: hydrantGeometry,
    bin: binGeometry,
    bench: benchGeometry,
  } = useStreetPropAssets();

  const hydrantMesh = useRef<THREE.InstancedMesh>(null);
  const binMesh = useRef<THREE.InstancedMesh>(null);
  const benchMesh = useRef<THREE.InstancedMesh>(null);

  useBreakawayProps(hydrantMesh, hydrantInstances, hydrantGeometry);
  useBreakawayProps(binMesh, binInstances, binGeometry);
  useBreakawayProps(benchMesh, benchInstances, benchGeometry);

  return (
    <>
      {Array.from(breakables, ([kind, items]) => (
        <BreakableBatch key={kind} kind={kind} items={items} />
      ))}
      <instancedMesh
        ref={hydrantMesh}
        args={[hydrantGeometry, undefined, hydrantInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors color="#d43a2a" roughness={0.7} />
      </instancedMesh>
      <instancedMesh
        ref={binMesh}
        args={[binGeometry, undefined, binInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors color="#2f3a34" roughness={0.9} />
      </instancedMesh>
      <instancedMesh
        ref={benchMesh}
        args={[benchGeometry, undefined, benchInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors color="#8a5a33" roughness={0.95} />
      </instancedMesh>
    </>
  );
}

interface RooftopsProps {
  city: CityData;
  seed: number;
}

const tankProfile = [
  [0, -0.5],
  [0.5, -0.5],
  [0.5, -0.39],
  [0.56, -0.39],
  [0.56, -0.33],
  [0.5, -0.33],
  [0.5, 0.24],
  [0.56, 0.24],
  [0.56, 0.3],
  [0.5, 0.3],
  [0.5, 0.36],
  [0.64, 0.36],
  [0, 0.58],
].map(([radius, height]) => new THREE.Vector2(radius, height));

/** Plant rooms, water tanks and masts break up the flat tops of the taller blocks. */
export function Rooftops({ city, seed }: RooftopsProps) {
  const {
    huts: hutInstances,
    tanks: tankInstances,
    masts: mastInstances,
  } = useMemo(() => {
    const rng = mulberry32(seed ^ 0x2f00f);

    const huts: Instance[] = [];
    const tanks: Instance[] = [];
    const masts: Instance[] = [];

    for (const b of city.buildings) {
      if (b.h < 14) {
        continue;
      }

      const hutW = Math.min(b.w, b.d) * 0.34;
      huts.push({
        pos: [b.x + (rng() - 0.5) * b.w * 0.3, b.h + 1.1, b.z + (rng() - 0.5) * b.d * 0.3],
        scale: [hutW, 2.2, hutW],
      });

      if (rng() < 0.45) {
        tanks.push({
          pos: [b.x - (rng() - 0.5) * b.w * 0.4, b.h + 1.7, b.z - (rng() - 0.5) * b.d * 0.4],
          scale: [1.5, 3.4, 1.5],
        });
      }

      if (b.h > 30 && rng() < 0.7) {
        masts.push({ pos: [b.x, b.h + 4.5, b.z], scale: [0.22, 9, 0.22] });
      }
    }

    return { huts, tanks, masts };
  }, [city, seed]);

  return (
    <>
      <InstanceBatch
        items={hutInstances}
        drawDistance={TREE_DRAW_DISTANCE}
        capacity={Math.max(1, hutInstances.length)}
        castShadow
        receiveShadow
      >
        <boxGeometry />
        <meshStandardMaterial color="#9aa1a8" roughness={0.9} />
      </InstanceBatch>
      <InstanceBatch
        items={tankInstances}
        drawDistance={TREE_DRAW_DISTANCE}
        capacity={Math.max(1, tankInstances.length)}
        castShadow
        receiveShadow
      >
        <latheGeometry args={[tankProfile, 10]} />
        <meshStandardMaterial color="#7d5a3c" roughness={0.95} />
      </InstanceBatch>
      <InstanceBatch
        items={mastInstances}
        drawDistance={TREE_DRAW_DISTANCE}
        capacity={Math.max(1, mastInstances.length)}
      >
        <boxGeometry />
        <meshStandardMaterial color="#c8ccd2" metalness={0.6} roughness={0.4} />
      </InstanceBatch>
    </>
  );
}
