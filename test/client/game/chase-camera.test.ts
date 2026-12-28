import { getEventListeners } from "node:events";
import { act, advance, createRoot } from "@react-three/fiber";
import { createElement } from "react";
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, expect, test, vi } from "vitest";
import { ChaseCamera } from "@/client/game/chase-camera";
import { replay } from "@/client/game/drive-lab";
import { cameraPose, drivingTelemetry, ownPose } from "@/client/game/driving-state";
import { buildGrid } from "@/shared/collision";
import { BOOST_MAX_SPEED } from "@/shared/vehicle";

const initialPose = { ...ownPose };
const initialTelemetry = { ...drivingTelemetry };
let root: ReturnType<typeof createRoot>;

async function mountCamera(reduce?: boolean, grid = buildGrid([])) {
  const query = Object.assign(new EventTarget(), { matches: reduce });
  const matchMedia = vi.fn(() => query);
  vi.stubGlobal("matchMedia", reduce === undefined ? undefined : matchMedia);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const camera = new PerspectiveCamera();
  root = createRoot(new EventTarget());
  const gl = { render: () => {}, setPixelRatio: () => {}, setSize: () => {}, shadowMap: {} };
  await root.configure({
    gl,
    camera,
    frameloop: "never",
    size: { width: 1, height: 1, top: 0, left: 0 },
  });
  await act(async () => {
    root.render(createElement(ChaseCamera, { grid, ramps: [] }));
    await Promise.resolve();
  });

  return { camera, query, matchMedia };
}

afterEach(async () => {
  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  vi.unstubAllGlobals();
  Object.assign(ownPose, initialPose);
  Object.assign(drivingTelemetry, initialTelemetry);
  cameraPose.yaw = 0;
  replay.active = false;
  replay.view.time = 0;
  Object.assign(replay.view.pose, initialPose);
});

function horizonTilt(camera: PerspectiveCamera) {
  return new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y;
}

test("leaving chase view releases the system preference listener", async () => {
  const { query } = await mountCamera(false);
  expect(getEventListeners(query, "change")).toHaveLength(1);
  await act(async () => {
    root.render(null);
    await Promise.resolve();
  });
  expect(getEventListeners(query, "change")).toHaveLength(0);
});

test("reduced motion keeps the horizon, boom and lens steady through drift, impact and boost", async () => {
  const { camera, query, matchMedia } = await mountCamera(true);
  advance(0.05);
  const position = camera.position.clone();
  ownPose.speed = BOOST_MAX_SPEED;
  Object.assign(drivingTelemetry, {
    steer: 1,
    drifting: true,
    impactPulse: 1,
    boosting: true,
    padPulse: 1,
  });
  advance(0.1);
  expect(camera.position).toEqual(position);
  expect(horizonTilt(camera)).toBeCloseTo(0);
  expect(camera.fov).toBe(58);
  expect(drivingTelemetry.impactPulse).toBe(1);

  query.matches = false;
  query.dispatchEvent(new Event("change"));
  advance(0.15);
  expect(camera.position.x).not.toBeCloseTo(0);
  expect(horizonTilt(camera)).not.toBeCloseTo(0);
  expect(camera.fov).toBeGreaterThan(58);

  query.matches = true;
  query.dispatchEvent(new Event("change"));
  advance(0.2);
  expect(horizonTilt(camera)).toBeCloseTo(0);
  expect(camera.fov).toBe(58);
  expect(matchMedia).toHaveBeenCalledExactlyOnceWith("(prefers-reduced-motion: reduce)");
});

test("reduced motion follows steering, snaps to recovery and stays in front of walls", async () => {
  const grid = buildGrid([{ minX: 95, maxX: 105, minZ: -6, maxZ: -4, base: 0, top: 12 }]);
  const { camera } = await mountCamera(true, grid);
  advance(0.05);
  ownPose.yaw = Math.PI / 2;
  advance(0.1);
  expect(camera.position.x).toBeLessThan(0);
  expect(cameraPose.yaw).toBeGreaterThan(0);
  ownPose.x = 100;
  ownPose.yaw = 0;
  drivingTelemetry.recoverySequence++;
  advance(0.15);
  expect(camera.position.x).toBe(100);
  expect(camera.position.z).toBeGreaterThan(-4);
  expect(camera.position.z).toBeLessThan(0);
  expect(cameraPose.yaw).toBeCloseTo(0);
});

test("a steady replay follows the recording without orbiting, rising or spinning with the cab", async () => {
  const { camera } = await mountCamera(true);
  replay.active = true;
  advance(0.05);
  const start = camera.position.clone();
  replay.view.time = 2;
  replay.view.pose.x = 10;
  replay.view.pose.yaw = Math.PI;
  advance(0.1);
  expect(camera.position).toEqual(start.add(new Vector3(10, 0, 0)));
  replay.active = false;
  advance(0.15);
  expect(camera.position.x).toBe(ownPose.x);
});

test("without matchMedia the normal boost zoom and replay orbit remain", async () => {
  const { camera } = await mountCamera();
  ownPose.speed = BOOST_MAX_SPEED;
  drivingTelemetry.boosting = true;
  advance(0.05);
  expect(camera.fov).toBe(71);
  replay.active = true;
  advance(0.1);
  const start = camera.position.clone();
  replay.view.time = 1;
  advance(0.15);
  expect(camera.position.x).not.toBeCloseTo(start.x);
  expect(camera.position.y).toBeCloseTo(start.y + 1);
});
