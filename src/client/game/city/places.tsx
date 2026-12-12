import { Text } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef } from "react";
import type * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  BLOCK_SIZE,
  GRID_SIZE,
  PITCH,
  ROAD_WIDTH,
  WORLD_HALF,
  blockCenter,
  type City as CityData,
  type Pos2,
} from "../../../shared/city";
import { storefrontModel, storefrontYaw } from "../../../shared/delivery-assets";
import { makeDisplayWindow } from "../textures";
import { useStreetPropAssets } from "../model-assets";
import { StaticInstances, type StaticInstance } from "../static-instances";
import { useInstances, type Instance } from "./instances";

const awningColors = ["#ff4f2e", "#00aeea", "#25bd69", "#f03363", "#9b62e7", "#ff8a20"];

const houseColors = ["#ffd28f", "#8bd1ea", "#ff9e96", "#9ddd85", "#d7a2ee"];

/** Yaw that turns a place's +z front toward the street corner it sits in. */
const grid = (v: number) =>
  blockCenter(
    Math.max(
      0,
      Math.min(GRID_SIZE - 1, Math.round((v + WORLD_HALF - ROAD_WIDTH - BLOCK_SIZE / 2) / PITCH)),
    ),
  );

function outwardYaw([x, z]: Pos2) {
  return Math.atan2(Math.sign(x - grid(x)) || 1, Math.sign(z - grid(z)) || 1);
}

/** Convert an offset inside a yawed place group to an instance in world space. */
function placeOffset([px, pz]: Pos2, yaw: number, x: number, y: number, z: number): Vec3 {
  const cosine = Math.cos(yaw);
  const sine = Math.sin(yaw);

  return [px + x * cosine + z * sine, y, pz - x * sine + z * cosine];
}

type Vec3 = [number, number, number];

/** All repeated place geometry is instanced; only restaurant text remains per-place. */
interface PlacePropsProps {
  city: CityData;
}

const dishes = ["bowl", "burger", "donut", "skewers"] as const;

type Dish = (typeof dishes)[number];

function restaurantDish(name: string): Dish {
  if (/Bagel|Waffle|Crepe|Churro/.test(name)) {
    return "donut";
  }

  if (/Wing|Satay|Kebab|Gyro/.test(name)) {
    return "skewers";
  }

  if (/Burger|Arepa|Bao/.test(name)) {
    return "burger";
  }

  return "bowl";
}

function PlaceProps({ city }: PlacePropsProps) {
  const props = useStreetPropAssets();
  const display = useMemo(() => makeDisplayWindow(), []);
  useEffect(() => () => display.dispose(), [display]);

  const groups = useMemo(() => {
    const restaurantShells: Instance[] = [];
    const houseShells: Instance[] = [];
    const roofs: Instance[] = [];
    const doors: Instance[] = [];
    const windows: Instance[] = [];
    const signPanels: Instance[] = [];
    const awnings: Instance[] = [];
    const signBoards: Instance[] = [];
    const trim: Instance[] = [];
    const accents: Instance[] = [];

    const plaques: Record<Dish, StaticInstance[]> = {
      bowl: [],
      burger: [],
      donut: [],
      skewers: [],
    };

    for (let index = 0; index < city.houses.length; index++) {
      const place = city.houses[index];
      const yaw = outwardYaw(place.pos);
      trim.push(
        { pos: placeOffset(place.pos, yaw, 0, 2.94, 0), rotY: yaw, scale: [6.48, 0.2, 6.48] },
        { pos: placeOffset(place.pos, yaw, 0, 2.07, 3.17), rotY: yaw, scale: [1.65, 0.15, 0.66] },
      );

      for (const face of [yaw, yaw + Math.PI / 2, yaw + Math.PI, yaw - Math.PI / 2]) {
        for (const x of [-1.8, 1.8]) {
          windows.push({ pos: placeOffset(place.pos, face, x, 1.6, 3.02), rotY: face });
          trim.push(
            {
              pos: placeOffset(place.pos, face, x, 1.03, 3.07),
              rotY: face,
              scale: [1.45, 0.13, 0.24],
            },
            {
              pos: placeOffset(place.pos, face, x, 1.6, 3.06),
              rotY: face,
              scale: [0.085, 1.14, 0.11],
            },
          );
        }
      }

      for (const side of [-1, 1]) {
        trim.push({
          pos: placeOffset(place.pos, yaw, side * 0.729, 1.13, 3.37),
          rotY: yaw,
          scale: [0.096, 1.83, 0.095],
        });
      }

      accents.push(
        {
          pos: placeOffset(place.pos, yaw, 0, 0.29, 3.27),
          rotY: yaw,
          scale: [1.78, 0.23, 0.78],
          color: "#d9bc92",
        },
        {
          pos: placeOffset(place.pos, yaw, 1.75, 4.22, -0.55),
          rotY: yaw,
          scale: [0.71, 1.35, 0.72],
          color: "#aa5944",
        },
        {
          pos: placeOffset(place.pos, yaw, 1.75, 4.94, -0.55),
          rotY: yaw,
          scale: [0.86, 0.14, 0.89],
          color: "#613d34",
        },
      );
      houseShells.push({
        pos: [place.pos[0], 1.5, place.pos[1]],
        rotY: yaw,
        color: houseColors[index % houseColors.length],
      });
      roofs.push({
        pos: placeOffset(place.pos, yaw, 0, 4.05, 0),
        rotY: yaw + Math.PI / 4,
        color: ["#be4841", "#40777b", "#b16437"][index % 3],
      });
      doors.push({
        pos: placeOffset(place.pos, yaw, 0, 0.95, 3.02),
        rotY: yaw,
      });
    }

    for (let index = 0; index < city.restaurants.length; index++) {
      const place = city.restaurants[index];

      if (storefrontModel(place.name)) {
        continue;
      }

      const yaw = outwardYaw(place.pos);

      const color = awningColors[index % awningColors.length];
      accents.push(
        {
          pos: placeOffset(place.pos, yaw, 0, 3.72, 0),
          rotY: yaw,
          scale: [8.65, 0.26, 6.18],
          color,
        },
        {
          pos: placeOffset(place.pos, yaw, 0, 3.49, 0),
          rotY: yaw,
          scale: [8.61, 0.16, 6.1],
          color: "#293648",
        },
        {
          pos: placeOffset(place.pos, yaw, 0, 4.04, -0.69),
          rotY: yaw,
          scale: [2.41, 0.48, 1.7],
          color: "#818283",
        },
      );

      for (const face of [yaw - Math.PI / 2, yaw + Math.PI / 2]) {
        plaques[restaurantDish(place.name)].push({
          position: placeOffset(place.pos, face, 0, 3.21, 4.37),
          rotation: [0, face, 0],
        });
        accents.push({
          pos: placeOffset(place.pos, face, 0, 3.2, 4.32),
          rotY: face,
          scale: [2.49, 1.62, 0.18],
          color: "#182431",
        });

        for (const x of [-1.4, 0, 1.4]) {
          windows.push({ pos: placeOffset(place.pos, face, x, 1.72, 4.28), rotY: face });
        }

        trim.push({
          pos: placeOffset(place.pos, face, 0, 1.14, 4.31),
          rotY: face,
          scale: [4.24, 0.12, 0.22],
        });
      }

      doors.push({ pos: placeOffset(place.pos, yaw, 0, 0.95, -3.02), rotY: yaw + Math.PI });

      for (const x of [-3.2, -1.6, 0, 1.6, 3.2]) {
        trim.push({
          pos: placeOffset(place.pos, yaw, x, 1.35, 3.08),
          rotY: yaw,
          scale: [0.12, 2, 0.16],
        });
      }

      trim.push({
        pos: placeOffset(place.pos, yaw, 0, 0.44, 3.13),
        rotY: yaw,
        scale: [6.62, 0.18, 0.3],
      });
      restaurantShells.push({
        pos: [place.pos[0], 1.9, place.pos[1]],
        rotY: yaw,
      });
      signPanels.push({
        pos: placeOffset(place.pos, yaw, 0, 1.35, 3.02),
        rotY: yaw,
      });
      awnings.push({
        pos: placeOffset(place.pos, yaw, 0, 2.85, 3.4),
        rotY: yaw,
        rotX: 0.5,
        color,
      });
      signBoards.push({
        pos: placeOffset(place.pos, yaw, 0, 4.15, 3.05),
        rotY: yaw,
      });
    }

    return {
      plaques,
      accents,
      trim,
      restaurantShells,
      houseShells,
      roofs,
      doors,
      windows,
      signPanels,
      awnings,
      signBoards,
    };
  }, [city]);

  const geometries = useMemo(
    () => ({
      restaurant: new RoundedBoxGeometry(8.5, 3.8, 6, 3, 0.22),
      house: new RoundedBoxGeometry(6, 3, 6, 3, 0.2),
      awning: new RoundedBoxGeometry(7.6, 0.16, 1.7, 2, 0.07),
      signBoard: new RoundedBoxGeometry(7, 1.1, 0.3, 2, 0.1),
    }),
    [],
  );

  const restaurantMesh = useRef<THREE.InstancedMesh>(null);
  const houseMesh = useRef<THREE.InstancedMesh>(null);
  const roofMesh = useRef<THREE.InstancedMesh>(null);
  const doorMesh = useRef<THREE.InstancedMesh>(null);
  const windowMesh = useRef<THREE.InstancedMesh>(null);
  const panelMesh = useRef<THREE.InstancedMesh>(null);
  const awningMesh = useRef<THREE.InstancedMesh>(null);
  const boardMesh = useRef<THREE.InstancedMesh>(null);
  const accentMesh = useRef<THREE.InstancedMesh>(null);
  useInstances(accentMesh, groups.accents);
  const trimMesh = useRef<THREE.InstancedMesh>(null);
  useInstances(trimMesh, groups.trim);
  useInstances(restaurantMesh, groups.restaurantShells);
  useInstances(houseMesh, groups.houseShells);
  useInstances(roofMesh, groups.roofs);
  useInstances(doorMesh, groups.doors);
  useInstances(windowMesh, groups.windows);
  useInstances(panelMesh, groups.signPanels);
  useInstances(awningMesh, groups.awnings);
  useInstances(boardMesh, groups.signBoards);

  return (
    <>
      {dishes.map((dish) => (
        <StaticInstances key={dish} geometry={props.dishes[dish]} items={groups.plaques[dish]}>
          <meshStandardMaterial vertexColors roughness={0.47} />
        </StaticInstances>
      ))}
      <instancedMesh
        ref={accentMesh}
        args={[undefined, undefined, groups.accents.length]}
        castShadow
      >
        <boxGeometry />
        <meshStandardMaterial />
      </instancedMesh>
      <instancedMesh ref={trimMesh} args={[undefined, undefined, groups.trim.length]} castShadow>
        <boxGeometry />
        <meshStandardMaterial color="#583e35" />
      </instancedMesh>
      <instancedMesh
        ref={restaurantMesh}
        args={[geometries.restaurant, undefined, groups.restaurantShells.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#ffd09b" roughness={0.86} />
      </instancedMesh>
      <instancedMesh
        ref={houseMesh}
        args={[geometries.house, undefined, groups.houseShells.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="white" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={roofMesh} args={[undefined, undefined, groups.roofs.length]} castShadow>
        <coneGeometry args={[4.7, 2.1, 4]} />
        <meshStandardMaterial roughness={0.86} flatShading />
      </instancedMesh>
      <instancedMesh ref={doorMesh} args={[undefined, undefined, groups.doors.length]}>
        <planeGeometry args={[1.1, 1.9]} />
        <meshStandardMaterial color="#4a3527" />
      </instancedMesh>
      <instancedMesh ref={windowMesh} args={[undefined, undefined, groups.windows.length]}>
        <planeGeometry args={[1.2, 1.1]} />
        <meshStandardMaterial
          map={display}
          emissiveMap={display}
          emissive="#ffd98c"
          emissiveIntensity={0.3}
        />
      </instancedMesh>
      <instancedMesh ref={panelMesh} args={[undefined, undefined, groups.signPanels.length]}>
        <planeGeometry args={[6.4, 1.9]} />
        <meshStandardMaterial
          map={display}
          emissiveMap={display}
          emissive="#ffb84c"
          emissiveIntensity={0.38}
        />
      </instancedMesh>
      <instancedMesh
        ref={awningMesh}
        args={[geometries.awning, undefined, groups.awnings.length]}
        castShadow
      >
        <meshStandardMaterial color="white" roughness={0.85} />
      </instancedMesh>
      <instancedMesh
        ref={boardMesh}
        args={[geometries.signBoard, undefined, groups.signBoards.length]}
      >
        <meshStandardMaterial color="#241f1c" />
      </instancedMesh>
    </>
  );
}

interface RestaurantSignProps {
  place: CityData["restaurants"][number];
}

function RestaurantSign({ place }: RestaurantSignProps) {
  return (
    <group
      position={[place.pos[0], 0, place.pos[1]]}
      rotation-y={storefrontModel(place.name) ? storefrontYaw(place) : outwardYaw(place.pos)}
    >
      <Suspense fallback={null}>
        <Text
          position={[0, storefrontModel(place.name) ? 4.5 : 4.15, 3.25]}
          fontSize={0.78}
          color="#ffd98c"
          anchorX="center"
          anchorY="middle"
          maxWidth={6.6}
        >
          {place.name}
        </Text>
      </Suspense>
    </group>
  );
}

interface PlacesProps {
  city: CityData;
}

/** Procedural houses plus restaurant shells; GLB storefronts stay on DeliveryAssets. */
export function Places({ city }: PlacesProps) {
  return (
    <>
      <PlaceProps city={city} />
      {city.restaurants.map((place) => (
        <RestaurantSign key={`r${place.id}`} place={place} />
      ))}
    </>
  );
}
