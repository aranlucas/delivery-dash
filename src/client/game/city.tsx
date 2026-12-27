import { Crowd } from "./city/crowd";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { Group } from "three";
import { WORLD_HALF, type City as CityData } from "../../shared/city";
import { DeliveryAssets } from "./delivery-assets";
import { LandmarkCity } from "./landmark-city";
import { makeAsphaltTexture } from "./textures";
import { Blocks, Buildings, Crosswalks, Expressway, RoadMarkings } from "./city/fabric";
import { BoostPads } from "./boost-pads";
import { Ramps } from "./ramp-structures";
import { FleetCars } from "./city/fleet";
import { Places } from "./city/places";
import {
  Greenery,
  PalmTrees,
  Rooftops,
  StreetFurniture,
  StreetLights,
  TrafficSignals,
} from "./city/scenery";

interface CityProps {
  city: CityData;
  seed: number;
  software: boolean;
}

export function City({ city, seed, software }: CityProps) {
  const asphalt = useMemo(() => makeAsphaltTexture(), []);
  useEffect(() => () => asphalt.dispose(), [asphalt]);
  const streetDetails = useRef<Group>(null);

  useFrame(({ camera }) => {
    // At island scale even a parked car spans only a couple of pixels. Avoid
    // rasterizing every street's props on the CPU until the camera zooms in.
    if (streetDetails.current) {
      streetDetails.current.visible = !software || camera.position.y < 600;
    }
  });

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow position={[0, 0, 0]}>
        <planeGeometry args={[WORLD_HALF * 2, WORLD_HALF * 2]} />
        <meshStandardMaterial map={asphalt} roughness={0.96} />
      </mesh>
      <Blocks city={city} />
      <RoadMarkings />
      <Crosswalks />
      <Buildings city={city} />
      <Rooftops city={city} seed={seed} />
      <Ramps city={city} />
      <Expressway city={city} />
      <BoostPads city={city} />
      <group ref={streetDetails}>
        <FleetCars city={city} />
        <Crowd city={city} seed={seed} />
        <TrafficSignals />
        <StreetFurniture city={city} seed={seed} />
        <Greenery city={city} seed={seed} />
        <PalmTrees city={city} seed={seed} />
        <StreetLights city={city} />
      </group>
      <LandmarkCity />
      <DeliveryAssets city={city} />
      <Places city={city} />
    </group>
  );
}
