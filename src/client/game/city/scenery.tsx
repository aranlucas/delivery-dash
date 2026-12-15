import { useFrame } from "@react-three/fiber";
import { ownPose, drivingRequests, reportImpact, cabVelocity } from "../driving-state";
import { CAR_ORIGIN_HEIGHT } from "../../../shared/vehicle";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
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
import { CROSSING_CENTER, CROSSING_WIDTH, WALK_HEIGHT, sidewalkHeight } from "./sidewalk";
import { makeFestivalBanner, makeStreetSigns } from "../textures";
import { useStreetPropAssets } from "../model-assets";
import { PROP_DRAW_DISTANCE, TREE_DRAW_DISTANCE, useInstances, type Instance } from "./instances";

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

  const trunkMesh = useRef<THREE.InstancedMesh>(null);
  const frondMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(trunkMesh, trunkInstances, TREE_DRAW_DISTANCE);
  useInstances(frondMesh, frondInstances, TREE_DRAW_DISTANCE);

  return (
    <>
      <instancedMesh
        ref={trunkMesh}
        args={[palmTrunk, undefined, trunkInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors color="#8e542d" roughness={0.96} />
      </instancedMesh>
      <instancedMesh
        ref={frondMesh}
        args={[palmFrond, undefined, frondInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors roughness={0.88} flatShading side={THREE.DoubleSide} />
      </instancedMesh>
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

  const trunkMesh = useRef<THREE.InstancedMesh>(null);
  const canopyMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(trunkMesh, trunkInstances, TREE_DRAW_DISTANCE);
  useInstances(canopyMesh, canopyInstances, TREE_DRAW_DISTANCE);

  return (
    <>
      <instancedMesh
        ref={trunkMesh}
        args={[treeWood, undefined, trunkInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#5d4630" roughness={1} />
      </instancedMesh>
      <instancedMesh
        ref={canopyMesh}
        args={[treeLeaves, undefined, canopyInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors roughness={0.9} />
      </instancedMesh>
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
  const banners = useRef<THREE.InstancedMesh>(null);

  const {
    poles: poleInstances,
    heads: headInstances,
    flags: bannerInstances,
  } = useMemo(() => {
    const flags: Instance[] = [];
    const poles: Instance[] = [];
    const heads: Instance[] = [];

    const put = (x: number, z: number, yaw: number) => {
      if (zoneAt(x, z, 2) || nearExpressway(city, x, z, 1)) {
        return;
      }

      flags.push({
        pos: [x + Math.sin(yaw) * 0.66, 4, z + Math.cos(yaw) * 0.66],
        rotY: yaw - Math.PI / 2,
      });
      poles.push({ pos: [x, 0, z], rotY: yaw });
      heads.push({ pos: [x, 0, z], rotY: yaw });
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

    return { poles, heads, flags };
  }, [city]);

  const poleMesh = useRef<THREE.InstancedMesh>(null);
  const headMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(banners, bannerInstances, 235);
  useInstances(poleMesh, poleInstances, PROP_DRAW_DISTANCE);
  useInstances(headMesh, headInstances, PROP_DRAW_DISTANCE);

  return (
    <>
      <instancedMesh ref={banners} args={[undefined, undefined, bannerInstances.length]}>
        <planeGeometry args={[1.08, 2.3]} />
        <meshStandardMaterial
          map={banner}
          side={THREE.DoubleSide}
          emissiveMap={banner}
          emissive="#fff0cf"
          emissiveIntensity={0.34}
        />
      </instancedMesh>
      <instancedMesh
        ref={poleMesh}
        args={[poleGeometry, undefined, poleInstances.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#3a3f46" metalness={0.6} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={headMesh} args={[lensGeometry, undefined, headInstances.length]}>
        <meshStandardMaterial color="#ffe9bd" emissive="#ffdf9e" emissiveIntensity={2.4} />
      </instancedMesh>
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

  const poleMesh = useRef<THREE.InstancedMesh>(null);
  const headMesh = useRef<THREE.InstancedMesh>(null);
  const greenMesh = useRef<THREE.InstancedMesh>(null);
  const redMesh = useRef<THREE.InstancedMesh>(null);
  const darkMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(poleMesh, poleInstances, PROP_DRAW_DISTANCE);
  useInstances(headMesh, headInstances, PROP_DRAW_DISTANCE);
  useInstances(greenMesh, greenInstances, PROP_DRAW_DISTANCE);
  useInstances(redMesh, redInstances, PROP_DRAW_DISTANCE);
  useInstances(darkMesh, darkInstances, PROP_DRAW_DISTANCE);

  return (
    <>
      <StreetSigns />
      <instancedMesh ref={poleMesh} args={[undefined, undefined, poleInstances.length]}>
        <boxGeometry />
        <meshStandardMaterial color="#2c3138" metalness={0.5} roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={headMesh} args={[undefined, undefined, headInstances.length]}>
        <boxGeometry />
        <meshStandardMaterial color="#15191d" roughness={0.8} />
      </instancedMesh>
      <instancedMesh ref={greenMesh} args={[undefined, undefined, greenInstances.length]}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#8bffb0" emissive="#25e06a" emissiveIntensity={2.6} />
      </instancedMesh>
      <instancedMesh ref={redMesh} args={[undefined, undefined, redInstances.length]}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#ffb0a6" emissive="#ff2d1a" emissiveIntensity={2.6} />
      </instancedMesh>
      <instancedMesh ref={darkMesh} args={[undefined, undefined, darkInstances.length]}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color="#242a30" roughness={0.4} />
      </instancedMesh>
    </>
  );
}

interface StreetFurnitureProps {
  city: CityData;
  seed: number;
}

interface PropMotion {
  launch: Float64Array;
  bearing: Float32Array;
  speed: Float32Array;
  transform: THREE.Object3D;
}

/** Keep impact motion keyed to the original prop even when distance culling repacks the mesh. */
function useBreakawayProps(
  ref: RefObject<THREE.InstancedMesh | null>,
  items: Instance[],
  radius: number,
) {
  const motion = useRef<PropMotion | null>(null);

  useLayoutEffect(() => {
    motion.current = {
      launch: new Float64Array(items.length).fill(-1),
      bearing: new Float32Array(items.length),
      speed: new Float32Array(items.length),
      transform: new THREE.Object3D(),
    };
  }, [items]);

  const packed = useInstances(ref, items, PROP_DRAW_DISTANCE, true);

  useFrame(({ clock }) => {
    const mesh = ref.current;
    const slots = packed.current;

    if (!mesh || !slots || !motion.current) {
      return;
    }

    const { transform, launch, bearing, speed } = motion.current;
    const sin = Math.sin(ownPose.yaw);
    const cos = Math.cos(ownPose.yaw);
    const now = clock.elapsedTime;

    for (let i = 0; i < items.length; i++) {
      const slot = slots[i];

      if (slot < 0) {
        continue;
      }

      const prop = items[i];
      const [x, y, z] = prop.pos;
      const dx = x - ownPose.x;
      const dz = z - ownPose.z;

      if (launch[i] < 0) {
        if (
          ownPose.speed < 1 ||
          ownPose.y > CAR_ORIGIN_HEIGHT + y + 0.85 ||
          Math.abs(dx * cos - dz * sin) > 1.24 + radius ||
          Math.abs(dx * sin + dz * cos) > 2.55 + radius
        ) {
          continue;
        }

        launch[i] = now;
        bearing[i] = Math.atan2(cabVelocity.vx + dx * 2, cabVelocity.vz + dz * 2);
        speed[i] = Math.min(12, 3 + ownPose.speed * 0.28);
        drivingRequests.propDrag = Math.min(0.22, drivingRequests.propDrag + 0.045);
        reportImpact(
          x,
          y + 0.6,
          z,
          -Math.sin(bearing[i]),
          -Math.cos(bearing[i]),
          ownPose.speed * 0.48,
        );
      }

      const elapsed = now - launch[i];

      if (elapsed > 6 && dx * dx + dz * dz > 45 * 45) {
        launch[i] = -1;
        transform.position.set(x, y, z);
        transform.rotation.set(0, prop.rotY ?? 0, 0);
      } else {
        const time = Math.min(1, elapsed);
        const travel = time * (1.4 - 0.6 * time) * speed[i];
        const px = x + Math.sin(bearing[i]) * travel;
        const pz = z + Math.cos(bearing[i]) * travel;
        const bounce = 4 * time * (1 - time) * speed[i] * 0.24;
        const angle = Math.PI * 2.5 * time;
        transform.position.set(
          px,
          sidewalkHeight(px, pz) + bounce + radius * 0.65 * Math.abs(Math.sin(angle)),
          pz,
        );
        transform.rotation.set(
          angle,
          (prop.rotY ?? 0) + time * (bearing[i] - (prop.rotY ?? 0)),
          0,
          "YXZ",
        );
      }

      transform.updateMatrix();
      mesh.setMatrixAt(slot, transform.matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  });
}

/** Kerbside clutter: hydrants, bins and benches spread along the sidewalks. */
export function StreetFurniture({ city, seed }: StreetFurnitureProps) {
  const {
    hydrants: hydrantInstances,
    bins: binInstances,
    benches: benchInstances,
  } = useMemo(() => {
    const rng = mulberry32(seed ^ 0x51de);

    const hydrants: Instance[] = [];
    const bins: Instance[] = [];
    const benches: Instance[] = [];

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

          if (roll < 0.34) {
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

    return { hydrants, bins, benches };
  }, [city, seed]);

  const {
    hydrant: hydrantGeometry,
    bin: binGeometry,
    bench: benchGeometry,
  } = useStreetPropAssets();

  const hydrantMesh = useRef<THREE.InstancedMesh>(null);
  const binMesh = useRef<THREE.InstancedMesh>(null);
  const benchMesh = useRef<THREE.InstancedMesh>(null);

  useBreakawayProps(hydrantMesh, hydrantInstances, 0.28);
  useBreakawayProps(binMesh, binInstances, 0.4);
  useBreakawayProps(benchMesh, benchInstances, 0.8);

  return (
    <>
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

  const hutMesh = useRef<THREE.InstancedMesh>(null);
  const tankMesh = useRef<THREE.InstancedMesh>(null);
  const mastMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(hutMesh, hutInstances, TREE_DRAW_DISTANCE);
  useInstances(tankMesh, tankInstances, TREE_DRAW_DISTANCE);
  useInstances(mastMesh, mastInstances, TREE_DRAW_DISTANCE);

  return (
    <>
      <instancedMesh
        ref={hutMesh}
        args={[undefined, undefined, Math.max(1, hutInstances.length)]}
        castShadow
        receiveShadow
      >
        <boxGeometry />
        <meshStandardMaterial color="#9aa1a8" roughness={0.9} />
      </instancedMesh>
      <instancedMesh
        ref={tankMesh}
        args={[undefined, undefined, Math.max(1, tankInstances.length)]}
        castShadow
        receiveShadow
      >
        <latheGeometry args={[tankProfile, 10]} />
        <meshStandardMaterial color="#7d5a3c" roughness={0.95} />
      </instancedMesh>
      <instancedMesh
        ref={mastMesh}
        args={[undefined, undefined, Math.max(1, mastInstances.length)]}
      >
        <boxGeometry />
        <meshStandardMaterial color="#c8ccd2" metalness={0.6} roughness={0.4} />
      </instancedMesh>
    </>
  );
}
