import { Environment, PerformanceMonitor } from "@react-three/drei";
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
import { SprintGhost } from "./sprint-ghost";
import { CheckpointGate, TargetBeacon, TargetPointer } from "./target-beacon";
import { ChaseCamera } from "./chase-camera";
import { CityViewCamera } from "./city-view-camera";
import { ownPose } from "./driving-state";
import { slowFrameMonitor, useRenderQuality } from "./render-quality";
import type { World } from "@dimforge/rapier3d-compat";
import { PhysicsWorld } from "./street-physics";
import { Weather, TyreTracks } from "./road-effects";
import { atmosphere, replay, useLab } from "./drive-lab";
import { updateTraffic } from "./traffic";
import { makeHarborSky, SUN_OFFSET } from "./textures";
import { PerfProbe } from "../ui/perf-overlay";

interface GameProps {
  seed: number;
  city: CityData;
  orders: Order[];
  course: string;
}

export function Game({ seed, city, orders, course }: GameProps) {
  const { dpr } = useRenderQuality();

  return (
    <Canvas
      shadows="percentage"
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping;
        gl.toneMappingExposure = 1.12;
      }}
      camera={{ position: [0, 5.4, -10], fov: 62, near: 0.35, far: 6000 }}
      dpr={dpr}
    >
      <Scene seed={seed} city={city} orders={orders} course={course} />
    </Canvas>
  );
}

interface SunProps {
  inspecting: boolean;
  shadows: boolean;
}

// Lock the light's projection to texels in its own view plane while following the cab.
const shadowSize = 2048;
const shadowRadius = 88;
const texel = (2 * shadowRadius) / shadowSize;
const sunAxis = SUN_OFFSET.clone().normalize();
const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunAxis).normalize();
const sunUp = new THREE.Vector3().crossVectors(sunAxis, sunRight);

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

    const center = target.position.set(x, 0, z);
    const u = center.dot(sunRight);
    const v = center.dot(sunUp);
    center.addScaledVector(sunRight, Math.round(u / texel) * texel - u);
    center.addScaledVector(sunUp, Math.round(v / texel) * texel - v);
    target.updateMatrixWorld();

    if (light.current) {
      light.current.position.copy(center).add(SUN_OFFSET);
      light.current.intensity = 4.25 * atmosphere.light;
      light.current.color.setRGB(
        1,
        0.87 - 0.45 * atmosphere.sunset,
        0.65 - 0.46 * atmosphere.sunset,
      );
    }
  });

  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={light}
        target={target}
        position={SUN_OFFSET}
        intensity={4.25}
        color="#fff0d3"
        castShadow={shadows}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-radius={1.55}
        shadow-bias={-0.00014}
        shadow-normalBias={0.055}
        shadow-camera-left={-shadowRadius}
        shadow-camera-right={shadowRadius}
        shadow-camera-top={shadowRadius}
        shadow-camera-bottom={-shadowRadius}
        shadow-camera-far={460}
      />
    </>
  );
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

function Scene({ seed, city, orders, course }: GameProps) {
  const world = useRef<World | null>(null);
  // Traffic must advance before default-priority collision and fleet callbacks.
  useFrame(({ clock }, dt) => {
    replay.advance(dt);
    updateTraffic(city, clock.elapsedTime);
  }, -1);
  const hemi = useRef<THREE.HemisphereLight>(null);
  useFrame(() => {
    if (hemi.current) {
      hemi.current.intensity = 1.49 * atmosphere.light;
    }
  });
  const playing = useLab((s) => s.playing);
  const players = useGameStore((s) => s.players);
  const selfId = useGameStore((s) => s.selfId);
  const phase = useGameStore((s) => s.phase);

  const mode = useGameStore((s) => s.mode);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const inspecting = cameraMode === "city" && phase === "racing";
  const self = ownPlayer({ players, selfId });
  const renderer = useThree((state) => state.gl);
  const software = useMemo(() => isSoftwareRenderer(renderer), [renderer]);
  const { ambientOcclusion } = useRenderQuality();
  const sky = useMemo(() => makeHarborSky(), []);
  useEffect(() => () => sky.dispose(), [sky]);

  if (!self) {
    return null;
  }

  const target = getObjective(mode, city, orders, self);

  return (
    <Suspense fallback={null}>
      <Environment map={sky} background={software ? "only" : true} environmentIntensity={0.51} />
      <fog attach="fog" args={["#a7cff4", inspecting ? 4500 : 65, inspecting ? 5800 : 460]} />
      <Weather />
      <TyreTracks />
      <hemisphereLight ref={hemi} intensity={1.49} color="#badbff" groundColor="#d8bdac" />
      <Sun inspecting={inspecting} shadows={!software} />
      <PhysicsWorld value={world}>
        <City city={city} seed={seed} software={software} />
        <OwnCar
          spawn={city.spawns[self.spawnIndex].pos}
          spawnYaw={city.spawns[self.spawnIndex].yaw}
          city={city}
          phase={phase}
          carrying={self.leg === "dropoff"}
          controlsEnabled={!inspecting && !playing}
        />
      </PhysicsWorld>
      {mode === "checkpoint" && <SprintGhost course={course} />}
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
      {!software && <CityLighting ambientOcclusion={ambientOcclusion} />}
      <PerformanceMonitor {...slowFrameMonitor} />
      <PerfProbe />
    </Suspense>
  );
}
