import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { CHECKPOINT_COUNT } from "../../shared/game-modes";
import { bestFor, finishRun, useBestRuns } from "../best-runs";
import { useGameStore } from "../store";
import { CarModel } from "./car-model";
import { ownPose } from "./driving-state";
import { createRecorder, ghostPose, poseAt, recordPose } from "./ghost-path";

const GHOST_OPACITY = 0.62;

/** Fade out near the player's taxi and the camera, so the ghost never covers the road. */
const FADE_START = 4;

const FADE_END = 14;

/** One ghost at most, so its fade can live on a single shared material. */
const ghostMaterial = new THREE.MeshStandardMaterial({
  color: "#48d7ff",
  emissive: "#00b4e6",
  emissiveIntensity: 0.8,
  roughness: 0.4,
  transparent: true,
  opacity: 0,
});

interface SprintGhostProps {
  course: string;
}

/** Records this Checkpoint Sprint run and drives the saved best beside it. Only local. */
export function SprintGhost({ course }: SprintGhostProps) {
  const recorder = useRef(createRecorder());
  const recordingFrom = useRef<number>(undefined);
  const phase = useGameStore((state) => state.phase);
  const best = useBestRuns((state) => (state.ghostOn ? bestFor(state.runs, course) : undefined));

  // Mounted after OwnCar, so this reads the pose the player sees this frame.
  useFrame(() => {
    const { phase: current, raceClock } = useGameStore.getState();

    if (current !== "racing" || raceClock === undefined) {
      return;
    }

    if (recordingFrom.current !== raceClock) {
      recordingFrom.current = raceClock;
      recorder.current = createRecorder();
    }

    recordPose(recorder.current, performance.now() - raceClock, ownPose);
  });

  useEffect(
    () =>
      useGameStore.subscribe((state, previous) => {
        if (state.splits !== previous.splits && state.splits.length === CHECKPOINT_COUNT) {
          const { path } = recorder.current;
          state.set({ sprintResult: finishRun({ course, splits: state.splits, path }) });
        }
      }),
    [course],
  );

  return best && (phase === "countdown" || phase === "racing") ? (
    <GhostCar path={best.path} />
  ) : null;
}

interface GhostCarProps {
  path: number[];
}

function GhostCar({ path }: GhostCarProps) {
  const root = useRef<THREE.Group>(null);
  const { gl, camera, scene } = useThree();

  useEffect(() => {
    // Build the shader during the countdown rather than on the ghost's first visible frame.
    if (root.current) {
      gl.compile(root.current, camera, scene);
    }

    return () => {
      ghostPose.active = false;
    };
  }, [gl, camera, scene]);

  useFrame((state) => {
    const node = root.current;
    const { phase, raceClock } = useGameStore.getState();

    if (!node) {
      return;
    }

    ghostPose.active =
      phase === "racing" &&
      raceClock !== undefined &&
      poseAt(path, performance.now() - raceClock, ghostPose);

    node.position.set(ghostPose.x, ghostPose.y, ghostPose.z);
    node.rotation.y = ghostPose.yaw;

    const gap = Math.min(
      Math.hypot(ghostPose.x - ownPose.x, ghostPose.z - ownPose.z),
      node.position.distanceTo(state.camera.position),
    );

    const fade = THREE.MathUtils.smoothstep(gap, FADE_START, FADE_END);
    ghostMaterial.opacity = GHOST_OPACITY * fade;
    node.visible = ghostPose.active && fade > 0;
  });

  return (
    <group ref={root} visible={false}>
      <CarModel color="#ffffff" ghostMaterial={ghostMaterial} />
    </group>
  );
}
