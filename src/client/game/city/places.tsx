import { Text } from "@react-three/drei";
import { Suspense, useMemo, useRef } from "react";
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

function PlaceProps({ city }: PlacePropsProps) {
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

      houseShells.push({
        pos: [place.pos[0], 1.5, place.pos[1]],
        rotY: yaw,
        color: houseColors[index % houseColors.length],
      });
      roofs.push({
        pos: placeOffset(place.pos, yaw, 0, 4.05, 0),
        rotY: yaw + Math.PI / 4,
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

      for (const face of [yaw - Math.PI / 2, yaw + Math.PI / 2]) {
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
        color: awningColors[index % awningColors.length],
      });
      signBoards.push({
        pos: placeOffset(place.pos, yaw, 0, 4.15, 3.05),
        rotY: yaw,
      });
    }

    return {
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
        <meshStandardMaterial color="#e85c42" roughness={0.86} flatShading />
      </instancedMesh>
      <instancedMesh ref={doorMesh} args={[undefined, undefined, groups.doors.length]}>
        <planeGeometry args={[1.1, 1.9]} />
        <meshStandardMaterial color="#4a3527" />
      </instancedMesh>
      <instancedMesh ref={windowMesh} args={[undefined, undefined, groups.windows.length]}>
        <planeGeometry args={[1.2, 1.1]} />
        <meshStandardMaterial color="#ffe6b0" emissive="#ffd98c" emissiveIntensity={0.9} />
      </instancedMesh>
      <instancedMesh ref={panelMesh} args={[undefined, undefined, groups.signPanels.length]}>
        <planeGeometry args={[6.4, 1.9]} />
        <meshStandardMaterial color="#fff0bd" emissive="#ffb84c" emissiveIntensity={0.55} />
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
