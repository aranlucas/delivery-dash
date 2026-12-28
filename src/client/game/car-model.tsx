import { useFrame } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CAR_SPECS, wheelPositions, type CarKind } from "./car-geometry";
import { replay, signPose } from "./drive-lab";
import { PhysicsWorld, createStreetProp } from "./street-physics";
import type { RigidBody, World } from "@dimforge/rapier3d-compat";
import { impact, cabVelocity, ownPose, drivingTelemetry, wheelDrive } from "./driving-state";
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

interface LooseSign {
  world: World;
  body: RigidBody;
  recovery: number;
}

interface TaxiSignProps {
  geometry: THREE.BufferGeometry;
}

function TaxiSign({ geometry }: TaxiSignProps) {
  const worldRef = useContext(PhysicsWorld);
  const mesh = useRef<THREE.Mesh>(null);
  const detached = useRef<LooseSign | null>(null);
  const last = useRef(impact.sequence);

  const center = useMemo(() => {
    geometry.computeBoundingBox();

    return geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
  }, [geometry]);

  const temp = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const sign = mesh.current;
    const world = worldRef?.current;

    if (!sign?.parent || !world) {
      return;
    }

    const loose = detached.current;

    if (loose && (loose.world !== world || loose.recovery !== drivingTelemetry.recoverySequence)) {
      if (loose.world === world) {
        world.removeRigidBody(loose.body);
      }

      detached.current = null;
      sign.position.set(0, 0, 0);
      sign.quaternion.identity();
    }

    if (last.current !== impact.sequence) {
      last.current = impact.sequence;

      if (!detached.current && !impact.landing && impact.strength > 0.8) {
        const body = createStreetProp(
          world,
          ownPose.x,
          ownPose.y + center.y,
          ownPose.z,
          ownPose.yaw,
          0.56,
          0.18,
          0.22,
        );

        body.setLinvel(
          {
            x: cabVelocity.vx * 0.32 + impact.nx * 4,
            y: 8,
            z: cabVelocity.vz * 0.32 + impact.nz * 4,
          },
          true,
        );
        body.setAngvel({ x: 6, y: 4, z: 2 }, true);
        detached.current = { body, world, recovery: drivingTelemetry.recoverySequence };
      }
    }

    const active = detached.current;

    if (replay.active) {
      const saved = replay.view.sign;

      if (!saved.detached) {
        sign.position.set(0, 0, 0);
        sign.quaternion.identity();

        return;
      }

      temp.position.set(saved.x, saved.y, saved.z);
      temp.quaternion.set(saved.qx, saved.qy, saved.qz, saved.qw);
    } else if (active) {
      active.body.translation(temp.position);
      active.body.rotation(temp.quaternion);
      signPose.detached = true;
      signPose.x = temp.position.x;
      signPose.y = temp.position.y;
      signPose.z = temp.position.z;
      signPose.qx = temp.quaternion.x;
      signPose.qy = temp.quaternion.y;
      signPose.qz = temp.quaternion.z;
      signPose.qw = temp.quaternion.w;
    } else {
      signPose.detached = false;
      sign.position.set(0, 0, 0);
      sign.quaternion.identity();

      return;
    }

    temp.updateMatrix();
    sign.parent.updateWorldMatrix(true, false);
    sign.matrix.copy(sign.parent.matrixWorld).invert().multiply(temp.matrix);
    sign.matrix.decompose(sign.position, sign.quaternion, sign.scale);
    sign.translateX(-center.x);
    sign.translateY(-center.y);
    sign.translateZ(-center.z);
  });

  return <mesh ref={mesh} geometry={geometry} material={topperMaterial} castShadow />;
}

interface WheelProps {
  position: Vec3;
  tyre: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  index: number;
}

function WheelMeshes({ tyre, rim }: Pick<WheelProps, "tyre" | "rim">) {
  return (
    <>
      <mesh geometry={tyre} material={tyreMaterial} castShadow />
      <mesh geometry={rim} material={rimMaterial} />
    </>
  );
}

function AnimatedWheel({ position, tyre, rim, index }: WheelProps) {
  const steering = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  useFrame(() => {
    if (spin.current) {
      spin.current.rotation.x = -(replay.active ? replay.view.angles : wheelDrive.angles)[index];
    }

    if (steering.current) {
      steering.current.position.y = position[1] - wheelDrive.heave;
    }

    if (index < 2 && steering.current) {
      steering.current.rotation.y = replay.active ? replay.view.steer : wheelDrive.steering;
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
          {kind === "taxi" &&
            (animateWheels ? (
              <TaxiSign geometry={geometry.topper} />
            ) : (
              <mesh geometry={geometry.topper} material={topperMaterial} castShadow />
            ))}
          {wheelPositions(spec).map((position, index) => {
            const props: WheelProps = {
              position,
              tyre: geometry.wheel,
              rim: geometry.rim,
              index,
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
