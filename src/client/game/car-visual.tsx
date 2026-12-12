import { Billboard, RoundedBox, Text } from "@react-three/drei";
import { Suspense } from "react";
import { CarModel, type CarLod } from "./car-model";
import type { CarKind } from "./car-geometry";
import { BoostFlames, DriftSmoke, RushTrails } from "./car-effects";

const TAXI_YELLOW = "#ffd400";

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
      <CarModel
        kind={modelKind}
        color={own ? TAXI_YELLOW : color}
        lod={lod}
        animateWheels={own}
        topperColor={own ? "#15191d" : color}
        topperEmissive={own ? "#ff8a00" : color}
        topperEmissiveIntensity={own ? 0.45 : 0.2}
      />
      {lod === "full" && carrying ? (
        <group position={[0, 0.56, -1.97]}>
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
      {name && lod !== "box" ? (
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
