import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CAR_SPECS, wheelPositions, type CarKind } from "./car-geometry";
import { drivingTelemetry, wheelDrive } from "./driving-state";
import { useVehicleAsset } from "./model-assets";

export type CarLod = "full" | "merged" | "distant";

type Vec3 = [number, number, number];

const glassMaterial = new THREE.MeshStandardMaterial({
  color: "#424055",
  metalness: 0.16,
  roughness: 0.12,
  envMapIntensity: 1.8,
});

const cabGlass = new THREE.MeshPhysicalMaterial({
  color: "#182336",
  transparent: true,
  opacity: 0.41,
  roughness: 0.09,
  clearcoat: 1,
  clearcoatRoughness: 0.12,
  envMapIntensity: 1.3,
});

const brightwork = new THREE.MeshStandardMaterial({
  color: "#edf0ff",
  vertexColors: true,
  metalness: 0.49,
  roughness: 0.2,
});

const trimMaterial = new THREE.MeshStandardMaterial({
  color: "#1b1f25",
  metalness: 0.35,
  roughness: 0.55,
});

const headlightMaterial = new THREE.MeshStandardMaterial({
  color: "#fff6da",
  emissive: "#ffedb8",
  emissiveIntensity: 2.2,
});

interface RearLampProps {
  geometry: THREE.BufferGeometry;
  local: boolean;
}

function RearLamps({ geometry, local }: RearLampProps) {
  const lens = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, dt) => {
    if (!local || !lens.current) {
      return;
    }

    const braking = drivingTelemetry.braking;
    lens.current.emissiveIntensity = THREE.MathUtils.damp(
      lens.current.emissiveIntensity,
      braking ? 1.6 : 0.26,
      28,
      dt,
    );
  });

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        ref={lens}
        color="#af1315"
        emissive="#ff1508"
        emissiveIntensity={0.26}
        roughness={0.23}
      />
    </mesh>
  );
}

const tyreMaterial = new THREE.MeshStandardMaterial({
  color: "#111317",
  roughness: 0.95,
});

const rimMaterial = new THREE.MeshStandardMaterial({
  color: "#d7dce3",
  metalness: 0.48,
  roughness: 0.28,
});

const topperMaterial = new THREE.MeshStandardMaterial({
  color: "#ffdf35",
  emissive: "#ffb000",
  emissiveIntensity: 0.48,
});

interface WheelProps {
  position: Vec3;
  tyre: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  radius: number;
  steerable: boolean;
}

function WheelMeshes({ tyre, rim }: Pick<WheelProps, "tyre" | "rim">) {
  return (
    <>
      <mesh geometry={tyre} material={tyreMaterial} castShadow />
      <mesh geometry={rim} material={rimMaterial} />
    </>
  );
}

function AnimatedWheel({ position, tyre, rim, radius, steerable }: WheelProps) {
  const steering = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (spin.current) {
      spin.current.rotation.x -= (wheelDrive.speed / radius) * dt;
    }

    if (steering.current) {
      steering.current.position.y = position[1] - wheelDrive.heave;
    }

    if (steerable && steering.current) {
      steering.current.rotation.y = THREE.MathUtils.lerp(
        steering.current.rotation.y,
        drivingTelemetry.steer * 0.46,
        Math.min(1, dt * 14),
      );
    }
  });

  return (
    <group ref={steering} position={position}>
      <group ref={spin}>
        <WheelMeshes tyre={tyre} rim={rim} />
      </group>
    </group>
  );
}

function StaticWheel({ position, tyre, rim }: WheelProps) {
  return (
    <group position={position}>
      <WheelMeshes tyre={tyre} rim={rim} />
    </group>
  );
}

interface CarModelProps {
  kind?: CarKind;
  color: string;
  lod?: CarLod;
  animateWheels?: boolean;
  /** Draws the merged car in this one material, without shadows. */
  ghostMaterial?: THREE.Material;
}

export function CarModel({
  kind = "taxi",
  color,
  lod = "full",
  animateWheels = false,
  ghostMaterial,
}: CarModelProps) {
  const bodyMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color,
        vertexColors: true,
        metalness: 0.17,
        roughness: 0.24,
        clearcoat: 0.82,
        clearcoatRoughness: 0.23,
      }),
    [color],
  );

  useEffect(() => () => bodyMaterial.dispose(), [bodyMaterial]);
  const geometry = useVehicleAsset(kind);
  const spec = CAR_SPECS[kind];

  if (ghostMaterial) {
    return (
      <>
        <mesh geometry={geometry.body} material={ghostMaterial} />
        <mesh geometry={geometry.glass} material={ghostMaterial} />
        <mesh geometry={geometry.fleetTrim} material={ghostMaterial} />
        <mesh geometry={geometry.topper} material={ghostMaterial} />
      </>
    );
  }

  return (
    <>
      <mesh geometry={geometry.body} material={bodyMaterial} castShadow receiveShadow />
      <mesh geometry={geometry.glass} material={kind === "taxi" ? cabGlass : glassMaterial} />
      {lod !== "full" && (
        <mesh geometry={geometry.fleetTrim} material={trimMaterial} receiveShadow />
      )}
      {lod === "full" && (
        <>
          {geometry.driver && (
            <mesh geometry={geometry.driver} castShadow receiveShadow>
              <meshStandardMaterial vertexColors roughness={0.8} />
            </mesh>
          )}
          <mesh geometry={geometry.bright} material={brightwork} receiveShadow />
          <mesh geometry={geometry.trim} material={trimMaterial} receiveShadow />
          <mesh geometry={geometry.headlights} material={headlightMaterial} />
          <RearLamps geometry={geometry.taillights} local={animateWheels} />
          {kind === "taxi" && (
            <mesh geometry={geometry.topper} material={topperMaterial} castShadow />
          )}
          {wheelPositions(spec).map((position, index) => {
            const props: WheelProps = {
              position,
              tyre: geometry.wheel,
              rim: geometry.rim,
              radius: spec.wheelRadius,
              steerable: index < 2,
            };

            const wheelKey = `${position[0]}:${position[2]}`;

            return animateWheels ? (
              <AnimatedWheel key={wheelKey} {...props} />
            ) : (
              <StaticWheel key={wheelKey} {...props} />
            );
          })}
        </>
      )}
    </>
  );
}
