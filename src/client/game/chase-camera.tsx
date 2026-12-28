import { replay } from "./drive-lab";
import { BOOST_MAX_SPEED } from "../../shared/vehicle";
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { queryRange, type SpatialGrid } from "../../shared/collision";
import type { Ramp } from "../../shared/city";
import {
  RAMP_BARRIER_WIDTH,
  rampBarrierHeight,
  rampHeight,
  rampUnderside,
  toLocalFrame,
} from "../../shared/ramps";
import { cameraPose, drivingTelemetry, ownPose } from "./driving-state";

interface ChaseCameraProps {
  grid: SpatialGrid;
  ramps: Ramp[];
}

const BASE_FOV = 58;
const CHASE_NEAR = 0.35;
const desired = new THREE.Vector3();

const look = new THREE.Vector3();

const sample = new THREE.Vector3();

function shortestAngle(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

const cameraCandidates: number[] = [];

function obstructed(x: number, y: number, z: number, grid: SpatialGrid, ramps: Ramp[]) {
  for (const ramp of ramps) {
    const { along, across } = toLocalFrame(x, z, ramp.x, ramp.z, ramp.yaw);

    // Give the lens clearance at thin faces and the launch lip, where point samples can miss a wall.
    if (Math.abs(along) > ramp.length / 2 + 0.45 || Math.abs(across) > ramp.width / 2 + 0.45) {
      continue;
    }

    const t = THREE.MathUtils.clamp(along / ramp.length + 0.5, 0, 1);

    const barrier =
      Math.abs(across) > ramp.width / 2 - RAMP_BARRIER_WIDTH - 0.45
        ? rampBarrierHeight(ramp, t)
        : 0;

    if (y <= rampHeight(ramp, t) + barrier + 0.25 && y > rampUnderside(ramp, t) - 0.25) {
      return true;
    }
  }

  const count = queryRange(grid, x - 1.2, z - 1.2, x + 1.2, z + 1.2, cameraCandidates);

  for (let index = 0; index < count; index++) {
    const box = grid.boxes[cameraCandidates[index]];

    if (
      y < box.top &&
      y > box.base - 1 &&
      x > box.minX - 1.2 &&
      x < box.maxX + 1.2 &&
      z > box.minZ - 1.2 &&
      z < box.maxZ + 1.2
    ) {
      return true;
    }
  }

  return false;
}

export function ChaseCamera({ grid, ramps }: ChaseCameraProps) {
  const reducedMotion = useRef(false);
  const replayOffset = useMemo(() => new THREE.Vector3(), []);
  const cameraYaw = useRef(ownPose.yaw);
  const roll = useRef(0);
  const previousX = useRef(ownPose.x);
  const previousZ = useRef(ownPose.z);
  const recoverySequence = useRef(drivingTelemetry.recoverySequence);
  const initialized = useRef(false);

  useLayoutEffect(() => {
    const query = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

    if (!query) {
      return;
    }

    const sync = () => {
      reducedMotion.current = query.matches;
    };

    sync();
    query.addEventListener("change", sync);

    return () => query.removeEventListener("change", sync);
  }, []);

  useFrame(({ clock, camera }, dt) => {
    const steady = reducedMotion.current;

    if (
      steady &&
      camera instanceof THREE.PerspectiveCamera &&
      (camera.fov !== BASE_FOV || camera.near !== CHASE_NEAR)
    ) {
      camera.fov = BASE_FOV;
      camera.near = CHASE_NEAR;
      camera.updateProjectionMatrix();
    }

    if (replay.active) {
      const p = replay.view.pose;

      // Hold the viewing angle through a crash, even when the recorded car spins.
      if (!steady || replayOffset.lengthSq() === 0) {
        const angle = p.yaw + 0.45 + replay.view.time * 0.62;
        replayOffset.set(-9 * Math.sin(angle), 3 + replay.view.time, -9 * Math.cos(angle));
      }

      camera.position.copy(replayOffset).add(p);
      look.set(p.x, p.y + 0.4, p.z);

      for (let i = 1; i <= 20; i++) {
        sample.lerpVectors(look, camera.position, i / 20);

        if (obstructed(sample.x, sample.y, sample.z, grid, ramps)) {
          camera.position.lerp(look, 1 - Math.max(0.15, (i - 2) / 20));
          camera.position.y = Math.max(camera.position.y, p.y + 3);
          break;
        }
      }

      camera.lookAt(p.x, p.y, p.z);
      initialized.current = false;

      return;
    }

    const d = Math.min(dt, 0.05);

    const recovered =
      !initialized.current || recoverySequence.current !== drivingTelemetry.recoverySequence;

    initialized.current = true;

    if (recovered) {
      replayOffset.set(0, 0, 0);
      recoverySequence.current = drivingTelemetry.recoverySequence;
      cameraYaw.current = ownPose.yaw;
      roll.current = 0;
    }

    const speedRatio = Math.min(1, ownPose.speed / BOOST_MAX_SPEED);
    const yawLag = 1 - Math.exp(-d * (4.2 + speedRatio * 1.8));
    cameraYaw.current += shortestAngle(cameraYaw.current, ownPose.yaw) * yawLag;

    const pullback = steady ? 0 : speedRatio;
    const distance = 7.95 + pullback * 0.35;
    // Airborne the camera hangs back and higher so the landing stays in frame.
    const height = ownPose.y + 2.68 + pullback * 0.37 + (drivingTelemetry.airborne ? 1.4 : 0);
    desired.set(
      ownPose.x - Math.sin(cameraYaw.current) * distance,
      height,
      ownPose.z - Math.cos(cameraYaw.current) * distance,
    );

    // Check the view of the car's body as well as the lens, so a launch lip cannot hide the taxi.
    let safeT = 1;
    const probes = Math.ceil(distance / 0.45);

    for (let i = 2; i <= probes; i++) {
      const t = i / probes;
      sample.set(
        THREE.MathUtils.lerp(ownPose.x, desired.x, t),
        THREE.MathUtils.lerp(ownPose.y + 0.2, desired.y, t),
        THREE.MathUtils.lerp(ownPose.z, desired.z, t),
      );

      if (obstructed(sample.x, sample.y, sample.z, grid, ramps)) {
        // A wall immediately behind the car needs a genuinely close camera. The previous 24%
        // floor could still leave the lens inside the facade after a sharp turn into a building.
        safeT = Math.max(0.08, t - 0.18);
        break;
      }
    }

    if (safeT < 1) {
      desired.set(
        THREE.MathUtils.lerp(ownPose.x, desired.x, safeT),
        Math.max(ownPose.y + 1.1, THREE.MathUtils.lerp(ownPose.y + 0.2, desired.y, safeT)),
        THREE.MathUtils.lerp(ownPose.z, desired.z, safeT),
      );
    }

    const shake = steady ? 0 : drivingTelemetry.impactPulse * 0.2;

    if (shake > 0.001) {
      desired.x += Math.sin(clock.elapsedTime * 67) * shake;
      desired.y += Math.cos(clock.elapsedTime * 59) * shake * 0.6;
    }

    if (recovered) {
      camera.position.copy(desired);
    } else {
      // Follow horizontal travel immediately. Smooth the boom around the car so
      // speed and frame rate don't change the apparent length of the boom.
      camera.position.x += ownPose.x - previousX.current;
      camera.position.z += ownPose.z - previousZ.current;
      camera.position.lerp(desired, 1 - Math.exp(-d * (7.5 + speedRatio * 7.5)));
    }

    previousX.current = ownPose.x;
    previousZ.current = ownPose.z;

    // A close camera aims at the body; looking far up the road would crop the rear of the car.
    const openView = THREE.MathUtils.smoothstep(safeT, 0.6, 1);

    const lookAhead = THREE.MathUtils.lerp(
      -Math.min(0.8, distance * safeT * 0.2),
      5.4 + speedRatio * 2.3,
      openView,
    );

    look.set(
      ownPose.x + Math.sin(ownPose.yaw) * lookAhead,
      ownPose.y + THREE.MathUtils.lerp(0.15, 0.13 + speedRatio * 0.16, openView),
      ownPose.z + Math.cos(ownPose.yaw) * lookAhead,
    );
    camera.lookAt(look);
    cameraPose.yaw = Math.atan2(look.x - camera.position.x, look.z - camera.position.z);

    if (steady) {
      roll.current = 0;

      return;
    }

    const targetRoll = -drivingTelemetry.steer * (drivingTelemetry.drifting ? 0.065 : 0.032);
    roll.current = THREE.MathUtils.lerp(roll.current, targetRoll, 1 - Math.exp(-d * 6));
    // lookAt writes the complete camera quaternion. Overwriting its Euler Z component can turn
    // the horizon by 90 degrees at some headings, so apply drift lean around the local view axis.
    camera.rotateZ(roll.current);

    if (!(camera instanceof THREE.PerspectiveCamera)) {
      return;
    }

    const perspective = camera;

    if (recovered) {
      perspective.near = CHASE_NEAR;
    }

    const targetFov =
      BASE_FOV +
      speedRatio * 9 +
      (drivingTelemetry.boosting || drivingTelemetry.padPulse > 0 ? 4 : 0);

    perspective.fov = recovered
      ? targetFov
      : THREE.MathUtils.lerp(perspective.fov, targetFov, 1 - Math.exp(-d * 4.5));
    perspective.updateProjectionMatrix();
  });

  return null;
}
