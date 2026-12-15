import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  DECK_HALF,
  GRID_SIZE,
  PITCH,
  ROAD_WIDTH,
  blockCenter,
  zoneAt,
  roadCenter,
  type City as CityData,
} from "../../../shared/city";
import {
  FACADE_STYLES,
  FACADE_TILE_X,
  storeys,
  makeAsphaltTexture,
  makeConcreteTexture,
  makeFacade,
  makeGrassTexture,
  makePavingTexture,
  makeSidewalkTexture,
} from "../textures";
import {
  CROSSING_WIDTH,
  CROSSING_OFFSET,
  INNER_EDGE,
  WALK_HEIGHT,
  sidewalkGeometry,
} from "./sidewalk";
import { Shopfronts } from "./shopfronts";
import { PROP_DRAW_DISTANCE, boxInstance, useInstances, type Instance } from "./instances";

const matrix = new THREE.Matrix4();

const position = new THREE.Vector3();

const quaternion = new THREE.Quaternion();

const scale = new THREE.Vector3();

const tint = new THREE.Color();
const white = new THREE.Color("white");

/**
 * Facades tile per storey instead of stretching over the whole box: a per-instance size attribute
 * scales the UVs in the shader, picking the right pair of dimensions for whichever face is drawn.
 * Without this a forty-metre tower and a nine-metre shop wear windows of wildly different sizes.
 */
function facadeMaterial(map: THREE.Texture, emissiveMap: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    map,
    emissiveMap,
    emissive: new THREE.Color("#eff9ff"),
    emissiveIntensity: 0.16,
    roughness: 0.82,
  });

  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 facadeSize;")
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        vec2 facadeScale = abs(normal.x) > 0.5
          ? vec2(facadeSize.z, facadeSize.y)
          : abs(normal.y) > 0.5
            ? vec2(facadeSize.x, facadeSize.z)
            : vec2(facadeSize.x, facadeSize.y);
        #ifdef USE_MAP
          vMapUv *= facadeScale;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv *= facadeScale;
        #endif`,
      );
  };

  return material;
}

interface BuildingDistrictProps {
  buildings: CityData["buildings"];
  style: (typeof FACADE_STYLES)[number];
}

function BuildingDistrict({ buildings, style }: BuildingDistrictProps) {
  const mesh = useRef<THREE.InstancedMesh>(null);

  const material = useMemo(() => {
    const { mapTexture, glowTexture } = makeFacade(style);

    return facadeMaterial(mapTexture, glowTexture);
  }, [style]);

  const geometry = useMemo(() => {
    const outline = new RoundedBoxGeometry(1, 1, 1, 2, 0.035);
    outline.setAttribute(
      "facadeSize",
      new THREE.InstancedBufferAttribute(
        new Float32Array(
          buildings.flatMap((b) => [
            b.w / FACADE_TILE_X,
            storeys(b.h, style.rows) / style.rows,
            b.d / FACADE_TILE_X,
          ]),
        ),
        3,
      ),
    );

    return outline;
  }, [buildings, style.rows]);

  useEffect(
    () => () => {
      material.map?.dispose();
      material.emissiveMap?.dispose();
      material.dispose();
      geometry.dispose();
    },
    [geometry, material],
  );
  useLayoutEffect(() => {
    const instanced = mesh.current;

    if (!instanced) {
      return;
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      instanced.setMatrixAt(
        i,
        matrix.compose(
          position.set(b.x, b.h / 2, b.z),
          quaternion.identity(),
          scale.set(b.w, b.h, b.d),
        ),
      );
      instanced.setColorAt(i, tint.set(b.color).lerp(white, 0.08));
    }

    instanced.instanceMatrix.needsUpdate = true;

    if (instanced.instanceColor) {
      instanced.instanceColor.needsUpdate = true;
    }
  }, [buildings]);

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, Math.max(1, buildings.length)]}
      castShadow
      receiveShadow
    />
  );
}

interface BuildingsProps {
  city: CityData;
}

export function Buildings({ city }: BuildingsProps) {
  const districts = useMemo(
    () => FACADE_STYLES.map((_, index) => city.buildings.filter((b) => b.district === index)),
    [city],
  );

  return (
    <>
      <Shopfronts city={city} />
      {FACADE_STYLES.map((style, index) => (
        <BuildingDistrict key={style.seed} buildings={districts[index]} style={style} />
      ))}
    </>
  );
}

interface BlocksProps {
  city: CityData;
}

/** One continuous perimeter meets either a lawn or a paved block at the same height. */
export function Blocks({ city }: BlocksProps) {
  const {
    walks: walkInstances,
    parkTops: parkTopInstances,
    cityTops: cityTopInstances,
  } = useMemo(() => {
    const localWalks: Instance[] = [];
    const localParkTops: Instance[] = [];
    const localCityTops: Instance[] = [];

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const x = blockCenter(gx);
        const z = blockCenter(gz);

        if (zoneAt(x, z)) {
          continue;
        }

        for (let side = 0; side < 4; side++) {
          localWalks.push({ pos: [x, 0, z], rotY: (side * Math.PI) / 2 });
        }

        const park = city.parks.some((p) => Math.abs(p[0] - x) < 1 && Math.abs(p[1] - z) < 1);
        (park ? localParkTops : localCityTops).push({ pos: [x, WALK_HEIGHT, z] });
      }
    }

    return { walks: localWalks, parkTops: localParkTops, cityTops: localCityTops };
  }, [city]);

  const walkGeometry = useMemo(() => sidewalkGeometry(), []);
  const sidewalk = useMemo(() => makeSidewalkTexture(), []);

  const topGeometry = useMemo(
    () => new THREE.PlaneGeometry(INNER_EDGE * 2, INNER_EDGE * 2).rotateX(-Math.PI / 2),
    [],
  );

  const paving = useMemo(() => makePavingTexture(), []);
  const grass = useMemo(() => makeGrassTexture(), []);
  useEffect(
    () => () => {
      walkGeometry.dispose();
      sidewalk.dispose();
      topGeometry.dispose();
      paving.dispose();
      grass.dispose();
    },
    [grass, paving, sidewalk, walkGeometry, topGeometry],
  );

  const walkMesh = useRef<THREE.InstancedMesh>(null);
  const parkMesh = useRef<THREE.InstancedMesh>(null);
  const cityMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(walkMesh, walkInstances);
  useInstances(parkMesh, parkTopInstances);
  useInstances(cityMesh, cityTopInstances);

  return (
    <>
      <instancedMesh
        ref={walkMesh}
        args={[walkGeometry, undefined, walkInstances.length]}
        receiveShadow
      >
        <meshStandardMaterial map={sidewalk} flatShading roughness={0.9} />
      </instancedMesh>
      <instancedMesh
        ref={parkMesh}
        args={[topGeometry, undefined, Math.max(1, parkTopInstances.length)]}
        receiveShadow
      >
        <meshStandardMaterial map={grass} roughness={0.95} />
      </instancedMesh>
      <instancedMesh
        ref={cityMesh}
        args={[topGeometry, undefined, Math.max(1, cityTopInstances.length)]}
        receiveShadow
      >
        <meshStandardMaterial map={paving} roughness={0.92} />
      </instancedMesh>
    </>
  );
}

interface RoadMarkingsProps {
  city: CityData;
}

export function RoadMarkings({ city }: RoadMarkingsProps) {
  const dashes = useMemo(() => {
    const items: Instance[] = [];

    // Keep centre dashes and shoulder lines inside each pair of crossings.
    const edge = ROAD_WIDTH / 2 - 2.5;
    const length = PITCH - 2 * CROSSING_OFFSET - CROSSING_WIDTH - 1;

    for (let i = 0; i < GRID_SIZE; i++) {
      for (let j = 0; j < GRID_SIZE; j++) {
        const center = blockCenter(j);
        const road = roadCenter(i);

        for (let d = center - 10.5; d <= center + 10.5; d += 7) {
          if (!zoneAt(road, d)) {
            items.push({ pos: [road, 0.03, d], scale: [0.35, 1, 3] });
          }

          if (!zoneAt(d, road)) {
            items.push({ pos: [d, 0.03, road], scale: [3, 1, 0.35] });
          }
        }

        for (const side of [-1, 1]) {
          const line = road + side * edge;

          if (!zoneAt(line, center)) {
            items.push({ pos: [line, 0.027, center], scale: [0.125, 1, length] });
          }

          if (!zoneAt(center, line)) {
            items.push({ pos: [center, 0.027, line], scale: [length, 1, 0.125] });
          }
        }
      }
    }

    // Lane dashes carry on across the elevated decks.
    for (const deck of city.decks) {
      const alongX = deck.maxX - deck.minX > deck.maxZ - deck.minZ;

      const from = alongX ? deck.minX : deck.minZ;
      const to = alongX ? deck.maxX : deck.maxZ;

      const cross = alongX ? (deck.minZ + deck.maxZ) / 2 : (deck.minX + deck.maxX) / 2;

      for (let d = from + 3; d < to - 3; d += 7) {
        items.push(
          alongX
            ? { pos: [d + 1.5, deck.height + 0.03, cross], scale: [3, 1, 0.35] }
            : {
                pos: [cross, deck.height + 0.03, d + 1.5],
                scale: [0.35, 1, 3],
              },
        );
      }
    }

    return items;
  }, [city]);

  const mesh = useRef<THREE.InstancedMesh>(null);
  useInstances(mesh, dashes, PROP_DRAW_DISTANCE);

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, dashes.length]} receiveShadow>
      <boxGeometry args={[1, 0.02, 1]} />
      <meshStandardMaterial color="#c9cdd3" roughness={0.8} />
    </instancedMesh>
  );
}

function addCrossing(items: Instance[], x: number, z: number, alongX: boolean) {
  for (let stripe = -3; stripe <= 3; stripe++) {
    const offset = stripe * 1.42;
    items.push({
      pos: alongX ? [x + offset, 0.026, z] : [x, 0.026, z + offset],
      scale: alongX ? [0.78, CROSSING_WIDTH, 1] : [CROSSING_WIDTH, 0.78, 1],
      rotX: -Math.PI / 2,
    });
  }
}

export function Crosswalks() {
  const stripes = useMemo(() => {
    const items: Instance[] = [];

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const x = roadCenter(gx);
        const z = roadCenter(gz);

        if (zoneAt(x, z, 8)) {
          continue;
        }

        for (const side of [-1, 1]) {
          const shift = side * CROSSING_OFFSET;

          if (gz > 0 || side > 0) {
            addCrossing(items, x, z + shift, true);
          }

          if (gx > 0 || side > 0) {
            addCrossing(items, x + shift, z, false);
          }
        }
      }
    }

    return items;
  }, []);

  const mesh = useRef<THREE.InstancedMesh>(null);
  useInstances(mesh, stripes, PROP_DRAW_DISTANCE);

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, stripes.length]} receiveShadow>
      <planeGeometry />
      <meshStandardMaterial color="#e1ded2" roughness={0.89} />
    </instancedMesh>
  );
}

export { Ramps } from "../ramp-structures";

interface ExpresswayProps {
  city: CityData;
}

export function Expressway({ city }: ExpresswayProps) {
  const concrete = useMemo(() => makeConcreteTexture(), []);

  const asphalt = useMemo(() => {
    const texture = makeAsphaltTexture();
    texture.repeat.set(1, 1);

    return texture;
  }, []);

  const decks = useMemo(
    () =>
      city.decks.map((deck) => {
        const width = deck.maxX - deck.minX;
        const depth = deck.maxZ - deck.minZ;

        const geometry = new THREE.PlaneGeometry(width, depth);
        const uv = geometry.attributes.uv;

        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, (uv.getX(i) * width) / 4, (uv.getY(i) * depth) / 4);
        }

        return { deck, geometry };
      }),
    [city],
  );

  useEffect(
    () => () => {
      concrete.dispose();
      asphalt.dispose();
    },
    [concrete, asphalt],
  );
  useEffect(
    () => () => {
      for (const { geometry } of decks) {
        geometry.dispose();
      }
    },
    [decks],
  );
  const pillars = useMemo(() => city.pillars.map(boxInstance), [city]);
  const rails = useMemo(() => city.rails.map(boxInstance), [city]);

  const caps = useMemo<Instance[]>(
    () =>
      city.rails.map((box) => ({
        pos: [(box.minX + box.maxX) / 2, box.top + 0.015, (box.minZ + box.maxZ) / 2],
        scale: [box.maxX - box.minX, 0.03, box.maxZ - box.minZ],
      })),
    [city],
  );

  const markings = useMemo<Instance[]>(() => {
    const items: Instance[] = [];

    for (const deck of city.decks) {
      const alongX = deck.maxX - deck.minX > deck.maxZ - deck.minZ;
      const start = alongX ? deck.minX : deck.minZ;
      const end = alongX ? deck.maxX : deck.maxZ;
      const cross = alongX ? (deck.minZ + deck.maxZ) / 2 : (deck.minX + deck.maxX) / 2;

      for (let u = start + 1; u + 3 < end; u += 7) {
        items.push({
          pos: alongX
            ? [u + 1.5, deck.height + 0.025, cross]
            : [cross, deck.height + 0.025, u + 1.5],
          scale: alongX ? [3, 0.025, 0.14] : [0.14, 0.025, 3],
        });
      }

      for (const side of [-1, 1]) {
        const edge = cross + side * (DECK_HALF - 0.75);
        items.push({
          pos: alongX
            ? [(start + end) / 2, deck.height + 0.025, edge]
            : [edge, deck.height + 0.025, (start + end) / 2],
          scale: alongX ? [end - start, 0.025, 0.16] : [0.16, 0.025, end - start],
        });
      }
    }

    return items;
  }, [city]);

  const pillarMesh = useRef<THREE.InstancedMesh>(null);
  const railMesh = useRef<THREE.InstancedMesh>(null);
  const capMesh = useRef<THREE.InstancedMesh>(null);
  const paintMesh = useRef<THREE.InstancedMesh>(null);

  useInstances(pillarMesh, pillars);
  useInstances(railMesh, rails);
  useInstances(capMesh, caps);
  useInstances(paintMesh, markings);

  return (
    <>
      {decks.map(({ deck, geometry }) => (
        <group key={`${deck.minX}:${deck.minZ}`}>
          <mesh
            position={[
              (deck.minX + deck.maxX) / 2,
              deck.height - 0.45,
              (deck.minZ + deck.maxZ) / 2,
            ]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[deck.maxX - deck.minX, 0.9, deck.maxZ - deck.minZ]} />
            <meshStandardMaterial map={concrete} color="#dad3c2" roughness={0.93} />
          </mesh>
          <mesh
            geometry={geometry}
            position={[
              (deck.minX + deck.maxX) / 2,
              deck.height + 0.008,
              (deck.minZ + deck.maxZ) / 2,
            ]}
            rotation-x={-Math.PI / 2}
            receiveShadow
          >
            <meshStandardMaterial map={asphalt} roughness={0.97} />
          </mesh>
        </group>
      ))}
      <instancedMesh
        ref={pillarMesh}
        args={[undefined, undefined, pillars.length]}
        castShadow
        receiveShadow
      >
        <boxGeometry />
        <meshStandardMaterial map={concrete} color="#d0c9b9" roughness={0.95} />
      </instancedMesh>
      <instancedMesh
        ref={railMesh}
        args={[undefined, undefined, rails.length]}
        castShadow
        receiveShadow
      >
        <boxGeometry />
        <meshStandardMaterial map={concrete} color="#eee3cc" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={capMesh} args={[undefined, undefined, caps.length]}>
        <boxGeometry />
        <meshStandardMaterial color="#e8ba53" roughness={0.76} />
      </instancedMesh>
      <instancedMesh ref={paintMesh} args={[undefined, undefined, markings.length]} receiveShadow>
        <boxGeometry />
        <meshStandardMaterial color="#ffedc4" roughness={0.88} />
      </instancedMesh>
    </>
  );
}

export { BoostPads } from "../boost-pads";
