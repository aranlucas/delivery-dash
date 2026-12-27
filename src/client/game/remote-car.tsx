import { CAR_ORIGIN_HEIGHT } from "../../shared/vehicle";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Pos2 } from "../../shared/city";
import { CarVisual } from "./car-visual";
import { rivalKindFor } from "./car-geometry";
import type { CarLod } from "./car-model";
import { remotePositions } from "../store";

const lodFor = (distanceSquared: number): CarLod =>
  distanceSquared < 60 * 60 ? "full" : distanceSquared < 120 * 120 ? "merged" : "distant";

const targetPosition = new THREE.Vector3();

interface RemoteCarProps {
  id: string;
  color: string;
  name: string;
  carrying: boolean;
  spawn: Pos2;
}

export function RemoteCar({ id, color, name, carrying, spawn }: RemoteCarProps) {
  const root = useRef<THREE.Group>(null);
  const yaw = useRef(0);
  const currentLod = useRef<CarLod>("full");
  const [lod, setLod] = useState<CarLod>("full");
  const kind = useMemo(() => rivalKindFor(id), [id]);
  useFrame(({ camera }, dt) => {
    const target = remotePositions.get(id);
    const node = root.current;

    if (!node) {
      return;
    }

    if (!target) {
      node.position.set(spawn[0], CAR_ORIGIN_HEIGHT, spawn[1]);
    } else {
      node.position.lerp(targetPosition.set(target.x, target.y, target.z), Math.min(1, dt * 9));
      yaw.current +=
        Math.atan2(Math.sin(target.yaw - yaw.current), Math.cos(target.yaw - yaw.current)) *
        Math.min(1, dt * 10);
      node.rotation.y = yaw.current;
    }

    // City View can inspect a rival far from our parked car; detail follows the viewer.
    const nextLod = lodFor(node.position.distanceToSquared(camera.position));

    if (nextLod !== currentLod.current) {
      currentLod.current = nextLod;
      setLod(nextLod);
    }
  });

  return (
    <group ref={root} position={[spawn[0], CAR_ORIGIN_HEIGHT, spawn[1]]}>
      <CarVisual color={color} carrying={carrying} name={name} kind={kind} lod={lod} />
    </group>
  );
}
