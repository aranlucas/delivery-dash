import { expect, test, vi, onTestFinished } from "vitest";
import { CarPhysics } from "@/client/game/car-physics";
import { generateCity, type AABB } from "@/shared/city";
import { buildGrid } from "@/shared/collision";
import { trafficCars, trafficMotion, updateTraffic } from "@/client/game/traffic";
import { updateNearMissPass } from "@/client/game/arcade-rewards";

const idle = { steer: 0, engine: 0, brake: 0, handbrake: false };

function setup(offset: number, speed: number, buildingAABBs: AABB[] = []) {
  const city = {
    ...generateCity(1),
    ramps: [],
    decks: [],
    buildingAABBs,
    collisionGrid: buildGrid(buildingAABBs),
  };

  const physics = new CarPhysics(city);
  updateTraffic(
    { trafficRoutes: [{ axis: "x", cross: 0, direction: -1, speed, offset, color: "red" }] },
    0.05,
  );
  onTestFinished(() => {
    physics.dispose();
    updateTraffic({ trafficRoutes: [] }, 0);
  });

  return physics;
}

test("a glancing wall strike sheds sideways motion without stalling the cab", () => {
  const physics = setup(100, 0, [{ minX: -4, maxX: -2.04, minZ: -10, maxZ: 10, base: 0, top: 10 }]);
  const pose = { x: 0, z: 0, yaw: -0.05 };
  const cab = { x: -4, y: 30 };
  physics.step(pose, cab, 0, 0, false, 0.05, vi.fn(), idle);
  expect(cab.x).toBeGreaterThan(0);
  expect(cab.y).toBeGreaterThan(28);
  expect(cab.y).toBeLessThan(30);
});

test("a head-on collision separates equal cars and conserves their combined momentum", () => {
  const physics = setup(3.5, 20);
  const pose = { x: 0, z: 0, yaw: Math.PI / 2 };
  const cab = { x: 20, y: 0 };
  const impact = vi.fn();
  physics.step(pose, cab, 0, 0, false, 0.05, impact, idle);
  const other = trafficMotion[0];
  expect(cab.x).toBeLessThan(0);
  expect(other.vx).toBeGreaterThan(0);
  expect(cab.x + other.vx).toBeCloseTo(0);
  expect(Math.abs(cab.x)).toBeLessThan(20);
  const after = { ...cab };
  expect(impact).toHaveBeenCalledTimes(1);
  physics.step(pose, cab, 0, 0, false, 0.05, impact, idle);
  expect(impact).toHaveBeenCalledTimes(1);
  expect(cab.x).toBeCloseTo(after.x);
  expect(cab.y).toBeCloseTo(after.y);
});

test("a fast crossing uses the entry side even when the centers would pass", () => {
  const physics = setup(3, 20);
  const impact = vi.fn();
  const pose = { x: 0, z: 0, yaw: Math.PI / 2 };
  physics.step(pose, { x: 60, y: 0 }, 0, 0, false, 0.05, impact, idle);
  expect(impact.mock.calls[0][0]).toBeCloseTo(-1);
  expect(impact.mock.calls[0][1]).toBeCloseTo(0);
  expect(impact.mock.calls[0][2]).toBeCloseTo(80);
  expect(pose.x).toBeLessThan(trafficCars[0].x);
  const pass = updateNearMissPass(undefined, 3.5, 0, 35, physics.traffic.hits.has(0));
  expect(updateNearMissPass(pass.tracker, 8, 0, 35).awarded).toBe(false);
});

test("a hop clears a previously active traffic collider", () => {
  const physics = setup(4, 0);
  const impact = vi.fn();
  const pose = { x: 0, z: 0, yaw: Math.PI / 2 };
  physics.step(pose, { x: 0, y: 0 }, 0, 0, false, 0.05, impact, idle);
  physics.step(pose, { x: 60, y: 0 }, 1.4, 0, true, 0.05, impact, idle);
  expect(impact).not.toHaveBeenCalled();
  expect(pose.x).toBeCloseTo(3);
  expect(trafficMotion[0].vx).toBeCloseTo(0);
});

test("a taxi can push a stopped car into a second car without a phantom second taxi strike", () => {
  const physics = setup(3, 0);
  updateTraffic(
    {
      trafficRoutes: [3, 8].map((offset) => ({
        axis: "x" as const,
        cross: 0,
        direction: 1 as const,
        speed: 0,
        offset,
        color: "red",
      })),
    },
    0,
  );
  const impact = vi.fn();
  physics.step({ x: 0, z: 0, yaw: Math.PI / 2 }, { x: 50, y: 0 }, 0, 0, false, 0.05, impact, idle);
  expect(trafficMotion[1].vx).toBeGreaterThan(1);
  expect(physics.traffic.hits).toEqual(new Set([0]));
  expect(impact).toHaveBeenCalledTimes(1);
});

test("traffic brakes for a stopped car before contact", () => {
  const physics = setup(3, 0);
  updateTraffic(
    {
      trafficRoutes: [
        { axis: "x", cross: 0, direction: 1, speed: 15, offset: 0, color: "red" },
        { axis: "x", cross: 0, direction: 1, speed: 0, offset: 12, color: "red" },
      ],
    },
    0,
  );
  physics.step({ x: 0, z: 20, yaw: 0 }, { x: 0, y: 0 }, 0, 0, false, 0.05, vi.fn(), idle);
  expect(trafficMotion[0].vx).toBeLessThan(15);
  expect(trafficMotion[1].vx).toBeCloseTo(0);
});
