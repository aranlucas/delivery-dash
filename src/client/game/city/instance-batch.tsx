import type { ThreeElements } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";
import { useInstances, type Instance } from "./instances";

interface InstanceBatchProps extends Omit<ThreeElements["instancedMesh"], "ref" | "args"> {
  items: Instance[];
  geometry?: THREE.BufferGeometry;
  /** Cull to this distance from the camera, as for useInstances. */
  drawDistance?: number;
  /** Instance buffer size; pass Math.max(1, items.length) where an empty batch must still allocate. */
  capacity?: number;
}

/** A static instanced mesh that uploads its own items. Children supply geometry and material. */
export function InstanceBatch({
  items,
  geometry,
  drawDistance,
  capacity = items.length,
  ...props
}: InstanceBatchProps) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useInstances(ref, items, drawDistance);

  return <instancedMesh ref={ref} args={[geometry, undefined, capacity]} {...props} />;
}
