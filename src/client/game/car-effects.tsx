import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CAR_ORIGIN_HEIGHT } from "../../shared/vehicle";
import { makeChassisShadow, makeTyreSmoke } from "./textures";
import { drivingTelemetry, impact } from "./driving-state";

const EXHAUST_POSITIONS = [-0.7, 0.7] as const;

export function BoostFlames() {
  const flames = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!flames.current) {
      return;
    }

    flames.current.visible =
      drivingTelemetry.boosting || drivingTelemetry.rushTier > 0 || drivingTelemetry.padPulse > 0;
    flames.current.scale.z =
      0.75 +
      drivingTelemetry.rushTier * 0.16 +
      drivingTelemetry.padPulse * 0.4 +
      Math.sin(state.clock.elapsedTime * 55) * 0.22;
  });

  return (
    <group ref={flames} position={[0, -0.555, -2.76]} visible={false}>
      {EXHAUST_POSITIONS.map((x) => (
        <group key={x} position-x={x}>
          <mesh position-z={-0.69} rotation-x={-Math.PI / 2}>
            <coneGeometry args={[0.165, 1.38, 12]} />
            <meshBasicMaterial color="#ff5b00" transparent opacity={0.68} depthWrite={false} />
          </mesh>
          <mesh position-z={-0.415} rotation-x={-Math.PI / 2}>
            <coneGeometry args={[0.112, 0.83, 12]} />
            <meshBasicMaterial color={[6, 2.5, 0.47]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const RUSH_COLORS = ["#00dcff", "#ffd400", "#ff4b28"] as const;

/** Code-native slipstream rings keep the burst readable without adding asset weight. */
export function RushTrails() {
  const rings = useRef<Array<THREE.Mesh | null>>([]);
  useFrame(({ clock }) => {
    const tier = drivingTelemetry.rushTier;

    for (let index = 0; index < rings.current.length; index++) {
      const ring = rings.current[index];

      if (!ring) {
        continue;
      }

      ring.visible = tier > 0;

      if (tier === 0) {
        continue;
      }

      const phase = (clock.elapsedTime * (2.7 + tier * 0.35) + index / rings.current.length) % 1;
      ring.position.z = -3.2 - phase * (7 + tier * 1.3);
      const scale = 0.7 + phase * (0.8 + tier * 0.12);
      ring.scale.set(scale, scale, 1);
      const material = ring.material;

      if (!(material instanceof THREE.MeshBasicMaterial)) {
        continue;
      }

      material.color.set(RUSH_COLORS[tier - 1]);
      material.opacity = (1 - phase) * 0.48;
    }
  });

  return (
    <group position-y={0.1}>
      {Array.from({ length: 4 }, (_, index) => (
        <mesh
          key={index}
          ref={(mesh) => {
            rings.current[index] = mesh;
          }}
          visible={false}
        >
          <torusGeometry args={[1.45, 0.055, 6, 24]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export function DriftSmoke() {
  const particles = useRef<Array<THREE.Sprite | null>>([]);
  const smoke = useMemo(() => makeTyreSmoke(), []);
  useEffect(() => () => smoke.dispose(), [smoke]);
  useFrame(({ clock }) => {
    const active = drivingTelemetry.drifting;

    for (let i = 0; i < particles.current.length; i++) {
      const particle = particles.current[i];

      if (!particle) {
        continue;
      }

      const phase = (clock.elapsedTime * 1.7 + i / particles.current.length) % 1;
      particle.visible = active;

      if (!active) {
        continue;
      }

      const side = i % 2 === 0 ? -1 : 1;
      particle.position.set(
        side * (1.14 + phase * 0.82),
        -0.56 + phase * 0.75,
        -1.57 - phase * 4.3,
      );
      particle.scale.setScalar(0.94 + phase * 2.25);
      particle.material.opacity = 0.85 * (1 - phase);
      particle.material.rotation = side * phase * 1.7 + i;
    }
  });

  return (
    <group>
      {Array.from({ length: 16 }, (_, i) => (
        <sprite
          key={i}
          ref={(mesh) => {
            particles.current[i] = mesh;
          }}
          visible={false}
        >
          <spriteMaterial map={smoke} transparent depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

export function ChassisShadow() {
  const shadow = useRef<THREE.Mesh>(null);
  const texture = useMemo(() => makeChassisShadow(), []);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(() => {
    if (shadow.current) {
      shadow.current.visible = !drivingTelemetry.airborne;
    }
  });

  return (
    <mesh ref={shadow} rotation-x={-Math.PI / 2} position-y={0.055 - CAR_ORIGIN_HEIGHT}>
      <planeGeometry args={[3.65, 6.95]} />
      <meshBasicMaterial map={texture} transparent opacity={0.69} depthWrite={false} />
    </mesh>
  );
}

/** One pooled burst in world space so sparks fall behind a moving cab. */
export function ImpactSparks() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const transform = useMemo(() => new THREE.Object3D(), []);
  const burst = useRef({ ...impact, age: 1 });
  useFrame((_, dt) => {
    const batch = mesh.current;

    if (!batch) {
      return;
    }

    const hit = burst.current;

    if (hit.sequence !== impact.sequence) {
      hit.sequence = impact.sequence;

      if (!impact.landing && impact.strength > 0.2) {
        Object.assign(hit, impact, { age: 0 });
      }
    }

    hit.age += Math.min(dt, 0.05);
    const t = hit.age;
    batch.visible = t < 0.43;

    if (!batch.visible) {
      return;
    }

    batch.count = Math.ceil(26 * hit.strength);

    for (let i = 0; i < batch.count; i++) {
      const speed = 4 + hit.strength * 9;
      const side = Math.sin(i * 2.4) * speed;
      const out = 1 + (i % 5) * 0.7;
      const vx = hit.nx * out + hit.nz * side;
      const vz = hit.nz * out - hit.nx * side;
      const vy = 1 + (i % 7) * 0.95;
      transform.position.set(hit.x + vx * t, hit.y + vy * t - 16 * t * t, hit.z + vz * t);
      transform.lookAt(
        transform.position.x + vx,
        transform.position.y + vy - 32 * t,
        transform.position.z + vz,
      );
      transform.scale.set(0.037, 0.037, (0.43 - t) * (0.35 + Math.abs(side) * 0.065));
      transform.updateMatrix();
      batch.setMatrixAt(i, transform.matrix);
    }

    batch.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, 26]}
      frustumCulled={false}
      visible={false}
    >
      <boxGeometry />
      <meshBasicMaterial
        color="#ffb432"
        toneMapped={false}
        blending={THREE.AdditiveBlending}
        transparent
        depthWrite={false}
      />
    </instancedMesh>
  );
}
