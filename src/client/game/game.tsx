import { Environment } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { City as CityData, Order } from "../../shared/city";
import { getObjective } from "../../shared/game-modes";
import { useGameStore, ownPlayer } from "../store";
import { CityLighting } from "./lighting";
import { City } from "./city";
import { OwnCar } from "./car";
import { RemoteCar } from "./remote-car";
import { CheckpointGate, TargetBeacon, TargetPointer } from "./target-beacon";
import { ChaseCamera } from "./chase-camera";
import { CityViewCamera } from "./city-view-camera";
import { ownPose } from "./driving-state";
import { updateTraffic } from "./traffic";
import { makeHarborSky } from "./textures";
import { PerfProbe } from "../ui/perf-overlay";

interface GameProps {
  seed: number;
  city: CityData;
  orders: Order[];
}

export function Game({ seed, city, orders }: GameProps) {
  return (
    <Canvas
      shadows="percentage"
      camera={{ position: [0, 5.4, -10], fov: 62, near: 0.35, far: 6000 }}
      dpr={[1, 1.5]}
    >
      <Scene seed={seed} city={city} orders={orders} />
    </Canvas>
  );
}

interface SunProps {
  inspecting: boolean;
  shadows: boolean;
}

/** The city outgrew a single static shadow frustum, so the sun rides along with the player. */
function Sun({ inspecting, shadows }: SunProps) {
  const light = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ controls }) => {
    const focus =
      inspecting && controls && "target" in controls && controls.target instanceof THREE.Vector3
        ? controls.target
        : undefined;

    const x = focus?.x ?? ownPose.x;
    const z = focus?.z ?? ownPose.z;

    target.position.set(x, 0, z);
    target.updateMatrixWorld();
    light.current?.position.set(x + 94, 104, z - 67);
  });

  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={light}
        target={target}
        position={[100, 128, -75]}
        intensity={3.65}
        color="#ffe3be"
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-radius={2.4}
        shadow-bias={-0.00026}
        shadow-normalBias={0.12}
        shadow-camera-left={-115}
        shadow-camera-right={115}
        shadow-camera-top={115}
        shadow-camera-bottom={-115}
        shadow-camera-far={460}
      />
    </>
  );
}

interface SceneProps {
  seed: number;
  city: CityData;
  orders: Order[];
}

// Software WebGL can expose float buffers yet take seconds to render the shadow
// map and post effects. Keep the baked shading and all models on those devices.
function isSoftwareRenderer(renderer: THREE.WebGLRenderer) {
  const context = renderer.getContext();
  const info = context.getExtension("WEBGL_debug_renderer_info");

  if (!info) {
    return false;
  }

  const name = String(context.getParameter(info.UNMASKED_RENDERER_WEBGL));

  return /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(name);
}

function Scene({ seed, city, orders }: SceneProps) {
  // Traffic must advance before default-priority collision and fleet callbacks.
  useFrame(({ clock }) => updateTraffic(city, clock.elapsedTime), -1);
  const players = useGameStore((s) => s.players);
  const selfId = useGameStore((s) => s.selfId);
  const phase = useGameStore((s) => s.phase);

  const mode = useGameStore((s) => s.mode);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const inspecting = cameraMode === "city" && phase === "racing";
  const self = ownPlayer({ players, selfId });
  const renderer = useThree((state) => state.gl);
  const software = useMemo(() => isSoftwareRenderer(renderer), [renderer]);
  const sky = useMemo(() => makeHarborSky(), []);
  useEffect(() => () => sky.dispose(), [sky]);

  if (!self) {
    return null;
  }

  const target = getObjective(mode, city, orders, self);

  return (
    <Suspense fallback={null}>
      <Environment map={sky} background={software ? "only" : true} environmentIntensity={0.32} />
      <fog attach="fog" args={["#b6e1f6", inspecting ? 4500 : 82, inspecting ? 5800 : 510]} />
      <hemisphereLight intensity={1.32} color="#fff6ee" groundColor="#ffc99a" />
      <Sun inspecting={inspecting} shadows={!software} />
      <City city={city} seed={seed} software={software} />
      <OwnCar
        spawn={city.spawns[self.spawnIndex].pos}
        spawnYaw={city.spawns[self.spawnIndex].yaw}
        city={city}
        phase={phase}
        color={self.color}
        carrying={self.leg === "dropoff"}
        controlsEnabled={!inspecting}
      />
      {players.map((p) =>
        p.id === self.id ? null : (
          <RemoteCar
            key={p.id}
            id={p.id}
            color={p.color}
            name={p.name}
            carrying={p.leg === "dropoff"}
            spawn={city.spawns[p.spawnIndex].pos}
          />
        ),
      )}
      {target && phase === "racing" && !inspecting && (
        <>
          {mode === "checkpoint" ? (
            <CheckpointGate place={target} number={self.checkpointIndex + 1} />
          ) : (
            <TargetBeacon pos={target.stop} dropoff={self.leg === "dropoff"} />
          )}
          <TargetPointer
            target={target.stop}
            dropoff={self.leg === "dropoff"}
            checkpoint={mode === "checkpoint"}
          />
        </>
      )}
      {inspecting ? (
        <CityViewCamera />
      ) : (
        <ChaseCamera grid={city.collisionGrid} ramps={city.ramps} />
      )}
      {!software && <CityLighting />}
      <PerfProbe />
    </Suspense>
  );
}
