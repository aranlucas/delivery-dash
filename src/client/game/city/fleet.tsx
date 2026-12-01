import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import type { City as CityData } from "../../../shared/city";
import type { CarKind } from "../car-geometry";
import { makeFleetGeometry, useVehicleAsset } from "../model-assets";
import { trafficCars } from "../traffic";
import { DRAW_EVERYTHING, drawRadius, shouldRecull } from "./draw-distance";

const matrix = new THREE.Matrix4();

const position = new THREE.Vector3();

const quaternion = new THREE.Quaternion();

const tint = new THREE.Color();

const UP = new THREE.Vector3(0, 1, 0);

const ONE = new THREE.Vector3(1, 1, 1);

interface CarFleet {
  write: (index: number, x: number, z: number, yaw: number) => void;
  paint: (index: number, color: string) => void;
  /** Draw only the first `count` instances and upload their matrices (and colours, if repainted). */
  flush: (count: number, drawn?: number) => void;
  meshes: ReactNode;
}

/**
 * Parked cars beyond this are a few pixels inside the fog, yet they cost as much as near ones.
 * The radius grows with camera height so City View still shows the whole island.
 */
const PARKED_DRAW_DISTANCE = 330;

/** Update mutable GPU buffers without changing React's memoized fleet descriptions. */
function queueMatrixUpload(mesh: THREE.InstancedMesh, count: number) {
  const attribute = mesh.instanceMatrix;
  // Preserve a full initialization upload if the frame loop runs before the next draw.
  const pendingCount = attribute.updateRanges[0]?.count ?? 0;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, Math.max(pendingCount, count * 16));
  attribute.needsUpdate = true;
}

/** Draw a prefix of the batch; colours were repacked alongside the matrices, so re-upload them. */
function setDrawnCount(mesh: THREE.InstancedMesh, drawn: number) {
  mesh.count = drawn;

  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
}

/** One instanced vehicle shape: painted bodywork plus glass, trim and lamp passes. */
function useCarFleet(kind: CarKind, colors: string[]): CarFleet {
  const asset = useVehicleAsset(kind);
  const parts = useMemo(() => makeFleetGeometry(asset), [asset]);
  useEffect(
    () => () => {
      parts.painted.dispose();
      parts.glass.dispose();
      parts.trim.dispose();
      parts.headlights.dispose();
      parts.taillights.dispose();
      parts.topper.dispose();
    },
    [parts],
  );

  const painted = useRef<THREE.InstancedMesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  const trim = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const tails = useRef<THREE.InstancedMesh>(null);
  const toppers = useRef<THREE.InstancedMesh>(null);

  const fleet = useMemo(
    () => [painted, glass, trim, heads, tails, ...(kind === "taxi" ? [toppers] : [])] as const,
    [kind],
  );

  const paint = useCallback((index: number, color: string) => {
    painted.current?.setColorAt(index, tint.set(color));
  }, []);

  const write = useCallback(
    (index: number, x: number, z: number, yaw: number) => {
      matrix.compose(position.set(x, 0, z), quaternion.setFromAxisAngle(UP, yaw), ONE);

      for (const ref of fleet) {
        ref.current?.setMatrixAt(index, matrix);
      }
    },
    [fleet],
  );

  const flush = useCallback(
    (count: number, drawn?: number) => {
      for (const ref of fleet) {
        if (!ref.current) {
          continue;
        }

        if (drawn !== undefined) {
          setDrawnCount(ref.current, drawn);
        }

        if (count) {
          queueMatrixUpload(ref.current, count);
        }
      }
    },
    [fleet],
  );

  const count = Math.max(1, colors.length);

  const meshes = useMemo(
    () => (
      <>
        <instancedMesh
          ref={painted}
          args={[parts.painted, undefined, count]}
          castShadow
          frustumCulled={false}
        >
          <meshStandardMaterial roughness={0.34} metalness={0.32} />
        </instancedMesh>
        <instancedMesh ref={glass} args={[parts.glass, undefined, count]} frustumCulled={false}>
          <meshStandardMaterial color="#162d3d" roughness={0.08} metalness={0.5} />
        </instancedMesh>
        <instancedMesh
          ref={trim}
          args={[parts.trim, undefined, count]}
          castShadow
          frustumCulled={false}
        >
          <meshStandardMaterial color="#191d23" roughness={0.4} metalness={0.25} />
        </instancedMesh>
        <instancedMesh
          ref={heads}
          args={[parts.headlights, undefined, count]}
          frustumCulled={false}
        >
          <meshStandardMaterial color="#fff6da" emissive="#ffedb8" emissiveIntensity={1.5} />
        </instancedMesh>
        <instancedMesh
          ref={tails}
          args={[parts.taillights, undefined, count]}
          frustumCulled={false}
        >
          <meshStandardMaterial color="#8a1a12" emissive="#ff2b1e" emissiveIntensity={1.3} />
        </instancedMesh>
        {kind === "taxi" ? (
          <instancedMesh
            ref={toppers}
            args={[parts.topper, undefined, count]}
            castShadow
            frustumCulled={false}
          >
            <meshStandardMaterial color="#f59e0b" emissive="#7c2d12" emissiveIntensity={0.25} />
          </instancedMesh>
        ) : null}
      </>
    ),
    [count, kind, parts],
  );

  return useMemo(() => ({ write, paint, flush, meshes }), [flush, meshes, paint, write]);
}

const FLEET_KINDS: CarKind[] = ["sedan", "van", "hatch", "sports", "taxi"];

type FleetSlot = { color: string; index: number; moving: boolean };

/** Traffic and parked cars share five shape-specific fleets, so every Blender vehicle appears. */
interface FleetCarsProps {
  city: CityData;
}

export function FleetCars({ city }: FleetCarsProps) {
  const groups = useMemo(() => {
    const output: Record<CarKind, FleetSlot[]> = {
      taxi: [],
      sedan: [],
      van: [],
      hatch: [],
      sports: [],
    };

    for (let index = 0; index < city.trafficRoutes.length; index++) {
      const route = city.trafficRoutes[index];
      output[FLEET_KINDS[index % FLEET_KINDS.length]].push({
        color: route.color,
        index,
        moving: true,
      });
    }

    for (let index = 0; index < city.parkedCars.length; index++) {
      const car = city.parkedCars[index];
      output[FLEET_KINDS[(index + 2) % FLEET_KINDS.length]].push({
        color: car.color,
        index,
        moving: false,
      });
    }

    return output;
  }, [city]);

  const sedanColors = useMemo(() => groups.sedan.map((slot) => slot.color), [groups]);
  const vanColors = useMemo(() => groups.van.map((slot) => slot.color), [groups]);
  const hatchColors = useMemo(() => groups.hatch.map((slot) => slot.color), [groups]);
  const sportsColors = useMemo(() => groups.sports.map((slot) => slot.color), [groups]);
  const taxiColors = useMemo(() => groups.taxi.map((slot) => slot.color), [groups]);
  const sedan = useCarFleet("sedan", sedanColors);
  const van = useCarFleet("van", vanColors);
  const hatch = useCarFleet("hatch", hatchColors);
  const sports = useCarFleet("sports", sportsColors);
  const taxi = useCarFleet("taxi", taxiColors);

  const fleets = useMemo(
    () => ({ sedan, van, hatch, sports, taxi }),
    [hatch, sedan, sports, taxi, van],
  );

  // Where the parked cars were last picked from; NaN forces a pick on the first frame.
  const culledAt = useRef({ x: Number.NaN, z: Number.NaN, radius: 0, time: -Infinity });
  useLayoutEffect(() => {
    culledAt.current = { x: Number.NaN, z: Number.NaN, radius: 0, time: -Infinity };
  }, [fleets, groups]);
  useFrame(({ camera, clock }) => {
    const { x, y, z } = camera.position;
    const radius = drawRadius(PARKED_DRAW_DISTANCE, y);
    const recull = shouldRecull(culledAt.current, x, z, radius, clock.elapsedTime);

    for (const kind of FLEET_KINDS) {
      const fleet = fleets[kind];
      const slots = groups[kind];
      let movingCount = 0;

      // Moving slots precede parking in each batch, and keep their slot and colour every frame.
      while (movingCount < slots.length && slots[movingCount].moving) {
        const car = trafficCars[slots[movingCount].index];

        if (car) {
          fleet.write(movingCount, car.x, car.z, car.yaw);
        }

        if (recull) {
          fleet.paint(movingCount, slots[movingCount].color);
        }

        movingCount++;
      }

      if (!recull) {
        fleet.flush(movingCount);
        continue;
      }

      // Parked cars only move in and out of range, so they are repacked behind traffic on a recull.
      let drawn = movingCount;

      for (let index = movingCount; index < slots.length; index++) {
        const car = city.parkedCars[slots[index].index];

        if (radius >= DRAW_EVERYTHING || Math.hypot(car.x - x, car.z - z) < radius) {
          fleet.write(drawn, car.x, car.z, car.yaw);
          fleet.paint(drawn, slots[index].color);
          drawn++;
        }
      }

      fleet.flush(drawn, drawn);
    }
  });

  return (
    <>
      {FLEET_KINDS.map((kind) => (
        <group key={kind}>{fleets[kind].meshes}</group>
      ))}
    </>
  );
}
