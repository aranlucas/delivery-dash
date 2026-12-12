import { Billboard, RoundedBox, Text } from "@react-three/drei";
import { Suspense } from "react";
import { CarModel, type CarLod } from "./car-model";
import type { CarKind } from "./car-geometry";
import { BoostFlames, DriftSmoke, RushTrails } from "./car-effects";

const TAXI_YELLOW = "#ffb100";

// Mount the parcel on the boot, or on the roof where a hatch, wing or cargo bay occupies it.
type ParcelPosition = [number, number, number];

const parcelPositions: Record<CarKind, ParcelPosition> = {
  taxi: [0, 0.71, -1.97],
  sedan: [0, 0.57, -2.1],
  sports: [0, 1, 0],
  hatch: [0, 1.34, -0.46],
  van: [0, 1.49, -0.93],
};

interface CarVisualProps {
  color: string;
  carrying: boolean;
  name?: string;
  own?: boolean;
  kind?: CarKind;
  lod?: CarLod;
}

/**
 * Shared lofted car model plus the delivery-specific topper, cargo, and effects.
 * Remote cars choose a silhouette and LOD; the player's taxi always stays full.
 */
export const CarVisual = ({
  color,
  carrying,
  name,
  own = false,
  kind = "taxi",
  lod = "full",
}: CarVisualProps) => {
  const modelKind = own ? "taxi" : kind;

  return (
    <group>
      <CarModel kind={modelKind} color={own ? TAXI_YELLOW : color} lod={lod} animateWheels={own} />
      {lod === "full" && carrying ? (
        <group position={parcelPositions[modelKind]}>
          <RoundedBox castShadow args={[1.35, 0.62, 0.85]} radius={0.055} smoothness={1}>
            <meshStandardMaterial color="#f6b73c" roughness={0.8} />
          </RoundedBox>
          <RoundedBox args={[0.2, 0.64, 0.87]} radius={0.04} smoothness={1}>
            <meshStandardMaterial color="#fff0ba" roughness={0.55} />
          </RoundedBox>
          <mesh position={[-0.35, 0.314, 0.04]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[0.38, 0.25]} />
            <meshStandardMaterial color="#fffbea" />
          </mesh>
        </group>
      ) : null}
      {own ? (
        <>
          <BoostFlames />
          <RushTrails />
          <DriftSmoke />
        </>
      ) : null}
      {name && lod !== "distant" ? (
        <Suspense fallback={null}>
          <Billboard position={[0, 3.2, 0]}>
            <Text fontSize={0.8} color="white" outlineWidth={0.05} outlineColor="#000">
              {name}
            </Text>
          </Billboard>
        </Suspense>
      ) : null}
    </group>
  );
};
