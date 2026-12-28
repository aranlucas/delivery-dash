import { createStreetProp } from "@/client/game/street-physics";
import { expect, test, vi, onTestFinished } from "vitest";
import { CarPhysics } from "@/client/game/car-physics";
import { generateCity } from "@/shared/city";
import { buildGrid } from "@/shared/collision";

const buildingAABBs = [{ minX: 3, maxX: 3.1, minZ: -10, maxZ: 10, base: 5, top: 6 }];

const city = {
  ...generateCity(1),
  buildingAABBs,
  collisionGrid: buildGrid(buildingAABBs),
  ramps: [],
  decks: [],
};

const idle = { engine: 0, brake: 0, steer: 0, handbrake: false };

function createPhysics(map: typeof city | ReturnType<typeof generateCity> = city) {
  const physics = new CarPhysics(map);
  onTestFinished(() => physics.dispose());

  return physics;
}

test("a boosted cab rebounds from a thin deck rail and retains motion along it", () => {
  const physics = createPhysics();
  const pose = { x: 0, z: 0, yaw: 0 };
  const speed = { x: 60, y: 15 };
  const impact = vi.fn();
  physics.step(pose, speed, 5, 0, false, 0.05, impact, idle);
  expect(pose.x).toBeLessThanOrEqual(1);
  expect(speed.x).toBeLessThan(0);
  expect(pose.z).toBeCloseTo(0.75);
  expect(impact).toHaveBeenCalledTimes(1);
  expect(impact.mock.calls[0][0]).toBeCloseTo(-1);
  expect(impact.mock.calls[0][2]).toBeCloseTo(60);
});

test("reset from the deck to the road clears the rail and any previous rebound", () => {
  const physics = createPhysics();
  const pose = { x: 0, z: 0, yaw: 0 };
  const impact = vi.fn();
  physics.step(pose, { x: 60, y: 0 }, 5, 0, false, 0.05, impact, idle);
  physics.reset();
  pose.yaw = Math.PI / 2;
  pose.x = 0;
  physics.step(pose, { x: 60, y: 0 }, 0, 0, false, 0.05, impact, idle);
  expect(pose.x).toBeCloseTo(3);
  expect(impact).toHaveBeenCalledTimes(1);
});

test("a hydraulic hop clears traffic and falls back within half a second of the apex", () => {
  const physics = createPhysics();
  const heights = [];
  let height = 0;
  let vertical = 12;

  for (let i = 1; i <= 12; i++) {
    const body = physics.step(
      { x: 0, z: 0, yaw: 0 },
      { x: 0, y: 0 },
      height,
      vertical,
      true,
      0.05,
      vi.fn(),
      idle,
    );

    height = body.position.y;
    vertical = body.velocity.y;
    heights.push(height);
  }

  expect(heights[4]).toBeGreaterThan(1.1);
  expect(height).toBeLessThan(0);
});

test("landing inside a rail separates the cab without launching it across the road", () => {
  const physics = createPhysics();
  const pose = { x: 2.9, z: 0, yaw: 0 };
  const speed = { x: 0, y: 0 };
  physics.step(pose, speed, 5, 0, false, 0.05, vi.fn(), idle);
  expect(pose.x).toBeLessThan(2.9);
  expect(Math.abs(speed.x)).toBeLessThan(16);
});

test("a boosted approach can climb a grade but cannot enter through the raised side", () => {
  const grade = { kind: "grade" as const, x: 0, z: 0, yaw: 0, length: 40, width: 13, height: 8 };
  const physics = createPhysics({ ...city, ramps: [grade] });
  const impact = vi.fn();
  const pose = { x: 0, z: -1, yaw: 0 };
  const uphill = { x: 0, y: 60 };
  physics.step(pose, uphill, 3.7, 0, false, 0.05, impact, idle);
  // The front axle crosses the midpoint and the uphill reaction slows the cab.
  expect(pose.z).toBeGreaterThan(1.35);
  expect(uphill.y).toBeLessThan(60);
  expect(uphill.y).toBeGreaterThan(50);
  expect(impact).not.toHaveBeenCalled();
  pose.x = -10;
  pose.yaw = Math.PI / 2;
  physics.step(pose, { x: 60, y: 0 }, 3.5, 0, false, 0.05, impact, idle);
  expect(pose.x).toBeLessThanOrEqual(-8.5);
  expect(impact).toHaveBeenCalledOnce();
});

test("wheels accelerate forward, steer left and brake on asphalt", () => {
  const physics = createPhysics();
  const pose = { x: 0, z: 0, yaw: 0 };
  const speed = { x: 0, y: 0 };
  const drive = { ...idle, engine: 31 };
  const impact = vi.fn();

  for (let i = 0; i < 30; i++) {
    physics.step(pose, speed, 0, 0, false, 1 / 60, impact, drive);
  }

  expect(speed.y).toBeGreaterThan(12);

  for (let i = 0; i < 30; i++) {
    physics.step(pose, speed, 0, 0, false, 1 / 60, impact, { ...idle, steer: 0.25 });
  }

  expect(pose.yaw).toBeGreaterThan(0.15);
  expect(speed.x).toBeGreaterThan(1);

  for (let i = 0; i < 60; i++) {
    physics.step(pose, speed, 0, 0, false, 1 / 60, impact, { ...idle, brake: 48 });
  }

  expect(Math.hypot(speed.x, speed.y)).toBeLessThan(1);
});

test("revving and steering in midair cannot change the flight path", () => {
  const physics = createPhysics();
  const pose = { x: 0, z: 0, yaw: 0 };
  const speed = { x: 0, y: 10 };
  physics.step(pose, speed, 2, 2, true, 0.05, vi.fn(), { ...idle, engine: 55, steer: 0.4 });
  expect(pose.yaw).toBe(0);
  expect(pose.z).toBeCloseTo(0.5);
  expect(speed.x).toBe(0);
  expect(speed.y).toBe(10);
});

test("a deck supports a landing from above without pulling a low car through from below", () => {
  const physics = createPhysics({
    ...city,
    decks: [{ minX: -10, maxX: 10, minZ: -8, maxZ: 8, height: 6 }],
  });

  expect(physics.groundHeight(0, 0, 0)).toBe(0);
  expect(physics.groundHeight(0, 0, 5, 0)).toBe(0);
  expect(physics.groundHeight(0, 0, 7, 0)).toBeCloseTo(6);
});

test("a boosted taxi reaches the end of a curved launch ramp without striking its rear face", () => {
  const kicker = {
    kind: "kicker" as const,
    x: 0,
    z: 0,
    yaw: 0,
    length: 14,
    width: 11,
    height: 3.8,
  };

  const physics = createPhysics({ ...city, ramps: [kicker] });
  const pose = { x: 0, z: -8, yaw: 0 };
  const speed = { x: 0, y: 52 };
  let height = 0;
  const impact = vi.fn();

  for (let frame = 0; frame < 20 && pose.z < 7; frame++) {
    physics.step(pose, speed, height, 0, false, 1 / 60, impact, idle);
    height = physics.groundHeight(pose.x, pose.z, height);
  }

  expect(pose.z).toBeGreaterThanOrEqual(7);
  expect(speed.y).toBeGreaterThan(30);
  expect(impact).not.toHaveBeenCalled();
});

test("a struck bin takes momentum from the taxi and settles back on the street", () => {
  const physics = createPhysics();
  const bin = createStreetProp(physics.world, 0, 0, 3, 0, 0.4, 0.6, 0.4);
  const speed = { x: 0, y: 30 };
  const pose = { x: 0, z: 0, yaw: 0 };
  physics.step(pose, speed, 0, 0, false, 0.05, vi.fn(), idle);
  expect(speed.y).toBeLessThan(30);
  expect(bin.linvel().z).toBeGreaterThan(0);

  for (let i = 0; i < 90; i++) {
    physics.step({ x: 0, z: -20, yaw: 0 }, { x: 0, y: 0 }, 0, 0, false, 1 / 30, vi.fn(), idle);
  }

  expect(bin.translation().z).toBeGreaterThan(3);
  expect(bin.translation().y).toBeGreaterThan(0.3);
  expect(Math.abs(bin.linvel().y)).toBeLessThan(0.1);
});
