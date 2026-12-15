import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { City } from "../../../shared/city";
import { cabVelocity, ownPose } from "../driving-state";
import { makeWalkers, type Walker } from "../pedestrians";
import { trafficCars, trafficMotion } from "../traffic";
import { sidewalkHeight } from "./sidewalk";

const capacity = 192;
const partsPerPerson = 20;

const shirts = [
  "#e72c27",
  "#29cef7",
  "#fff6df",
  "#ffb400",
  "#48db86",
  "#a77aff",
  "#f4519a",
  "#1456be",
];

const skins = ["#c47745", "#ffbd87", "#914832", "#f8a46a"];
const pants = ["#192348", "#4b729e", "#342730", "#ebe4b9"];
const hair = ["#311c19", "#e08b2c", "#191320", "#633622"];

// Joint transforms share a single coloured batch, including the shoes and faces.
class CrowdBatch {
  private root = new THREE.Matrix4();
  private part = new THREE.Object3D();
  private tint = new THREE.Color();
  count = 0;

  private draw(
    mesh: THREE.InstancedMesh,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    pitch = 0,
    roll = 0,
  ) {
    const part = this.part;
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    part.rotation.set(pitch, 0, roll);
    part.updateMatrix();
    part.matrix.premultiply(this.root);
    mesh.setMatrixAt(this.count, part.matrix);
    mesh.setColorAt(this.count++, this.tint.set(color));
  }

  person(mesh: THREE.InstancedMesh, p: Walker) {
    const style = p.style;
    const shirt = shirts[style % shirts.length];
    const skin = skins[Math.floor(style / 3) % 4];
    const trousers = pants[style % 4];
    const crown = hair[Math.floor(style / 2) % 4];
    const leap = Math.min(1, p.lift * 3.4);
    const wave = Math.sin(p.stride) * (1 - leap);
    const height = 0.95 + 0.025 * (style % 6);
    const hip = 0.86 - p.crouch + 0.038 * Math.abs(wave);
    const fear = Math.min(1, p.alarm * 2.4);
    this.root.makeRotationY(p.yaw);
    this.root.scale(this.part.scale.setScalar(height));
    this.root.setPosition(p.x, sidewalkHeight(p.x, p.z) + p.lift, p.z);
    this.draw(mesh, trousers, 0, hip, 0, 0.37, 0.22, 0.255);
    this.draw(mesh, shirt, 0, hip + 0.3, 0.03, 0.46, 0.55, 0.29, 0.08 + leap * 0.23);
    this.draw(mesh, skin, 0, hip + 0.727, 0.06, 0.29, 0.33, 0.28);
    this.draw(mesh, crown, 0, hip + 0.865, 0.03, 0.325, 0.14, 0.325);
    this.draw(mesh, crown, 0, hip + 0.74, -0.06, 0.31, 0.23, 0.14);

    if (style % 3 === 0) {
      this.draw(mesh, shirt, 0, hip + 0.88, 0.09, 0.35, 0.115, 0.43);
    } else if (style % 3 === 1) {
      this.draw(mesh, "#151628", 0, hip + 0.76, 0.198, 0.294, 0.072, 0.04);
    } else {
      this.draw(mesh, crown, 0, hip + 0.65, -0.164, 0.19, 0.32, 0.16, 0.35);
    }

    for (let side = -1; side <= 1; side += 2) {
      if (style % 3 !== 1) {
        this.draw(mesh, "#241920", side * 0.062, hip + 0.755, 0.198, 0.032, 0.04, 0.016);
      }

      const thigh = -side * wave * 0.57 - leap * (side === 1 ? 1.15 : 0.32) - p.crouch * 3;

      const shin =
        thigh + 0.15 + Math.max(0, side * Math.cos(p.stride)) * 0.51 + leap * 1.04 + p.crouch * 5;

      const kneeY = hip - 0.395 * Math.cos(thigh);
      const kneeZ = -0.395 * Math.sin(thigh);
      const ankleY = kneeY - 0.395 * Math.cos(shin);
      const ankleZ = kneeZ - 0.395 * Math.sin(shin);
      this.draw(
        mesh,
        trousers,
        side * 0.108,
        (hip + kneeY) / 2,
        kneeZ / 2,
        0.18,
        0.445,
        0.198,
        thigh,
      );
      this.draw(
        mesh,
        trousers,
        side * 0.108,
        (kneeY + ankleY) / 2,
        (kneeZ + ankleZ) / 2,
        0.155,
        0.41,
        0.17,
        shin,
      );
      this.draw(
        mesh,
        "#fff5df",
        side * 0.108,
        Math.max(0.072, ankleY),
        ankleZ + 0.052,
        0.18,
        0.137,
        0.302,
      );
      const swing = side * wave * 0.55;
      const spread = 0.16 + fear * 2.13;
      const elbowX = side * (0.244 + Math.sin(spread) * 0.305);
      const elbowY = hip + 0.47 - Math.cos(spread) * Math.cos(swing) * 0.305;
      const elbowZ = -Math.sin(swing) * Math.cos(spread) * 0.305;
      this.draw(
        mesh,
        shirt,
        (side * 0.244 + elbowX) / 2,
        (hip + 0.47 + elbowY) / 2,
        elbowZ / 2,
        0.162,
        0.35,
        0.174,
        swing,
        side * spread,
      );
      const bend = swing - 0.32;
      this.draw(
        mesh,
        skin,
        elbowX + side * Math.sin(spread) * 0.31,
        elbowY - Math.cos(spread) * Math.cos(bend) * 0.31,
        elbowZ - Math.sin(bend) * Math.cos(spread) * 0.31,
        0.146,
        0.157,
        0.155,
        bend,
        side * spread,
      );
      this.draw(
        mesh,
        skin,
        elbowX + side * Math.sin(spread) * 0.144,
        elbowY - Math.cos(spread) * Math.cos(bend) * 0.144,
        elbowZ - Math.sin(bend) * Math.cos(spread) * 0.144,
        0.13,
        0.33,
        0.13,
        bend,
        side * spread,
      );
    }
  }
}

interface CrowdProps {
  city: City;
  seed: number;
}

function startCrowd(city: City, seed: number) {
  return {
    people: makeWalkers(city, seed),
    batch: new CrowdBatch(),
    vehicle: { x: 0, z: 0, vx: 0, vz: 0 },
  };
}

export function Crowd({ city, seed }: CrowdProps) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new RoundedBoxGeometry(1, 1, 1, 1, 0.22), []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const simulation = useRef<ReturnType<typeof startCrowd> | null>(null);
  useLayoutEffect(() => {
    simulation.current = startCrowd(city, seed);
  }, [city, seed]);

  useFrame(({ camera }, dt) => {
    const crowd = mesh.current;

    if (!crowd || !simulation.current) {
      return;
    }

    const { people, batch, vehicle } = simulation.current;
    batch.count = 0;

    if (camera.position.y > 85) {
      crowd.count = 0;

      return;
    }

    for (const p of people) {
      const dx = p.cx - camera.position.x;
      const dz = p.cz - camera.position.z;

      if (dx * dx + dz * dz > 119 * 119) {
        continue;
      }

      if (ownPose.y < 2.8) {
        vehicle.x = ownPose.x;
        vehicle.z = ownPose.z;
        vehicle.vx = cabVelocity.vx;
        vehicle.vz = cabVelocity.vz;
        p.evade(city, vehicle);
      }

      if (p.alarm === 0) {
        for (let i = 0; i < trafficCars.length; i++) {
          const car = trafficCars[i];

          if (Math.abs(car.x - p.x) > 19 || Math.abs(car.z - p.z) > 19) {
            continue;
          }

          const motion = trafficMotion[i];
          vehicle.x = car.x;
          vehicle.z = car.z;
          vehicle.vx = motion.vx;
          vehicle.vz = motion.vz;
          p.evade(city, vehicle);
        }
      }

      p.advance(Math.min(dt, 0.06), ownPose.x, ownPose.z);
      batch.person(crowd, p);

      if (batch.count + partsPerPerson > capacity * partsPerPerson) {
        break;
      }
    }

    crowd.count = batch.count;
    crowd.instanceMatrix.needsUpdate = true;

    if (crowd.instanceColor) {
      crowd.instanceColor.needsUpdate = true;
    }
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, undefined, capacity * partsPerPerson]}
      frustumCulled={false}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial roughness={0.88} />
    </instancedMesh>
  );
}
