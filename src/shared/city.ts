import { MAX_PLAYERS } from "./protocol.ts";
import {
  storefrontModel,
  storefrontYaw,
  modelColliders,
  jumpGatePosition,
} from "./delivery-assets.ts";
import {
  RAMP_BARRIER_WIDTH,
  RAMP_BARRIER_HEIGHT,
  rampSurface,
  rampBlocks,
  toLocalFrame,
  rampUnderside,
} from "./ramps.ts";

import { mulberry32, randomInt } from "./rng.ts";
import { buildGrid, queryRange, type SpatialGrid } from "./collision.ts";

export const GRID_SIZE = 20;

export const BLOCK_SIZE = 36;

export const ROAD_WIDTH = 14;

export const PITCH = BLOCK_SIZE + ROAD_WIDTH;

export const WORLD_HALF = (GRID_SIZE * PITCH) / 2;

/** How far a car may snap up onto a surface. Anything taller than this is a wall. */
export const STEP_UP = 2.2;

/** Half width of an elevated expressway deck and its approach ramps. */
export const DECK_HALF = 6.5;

export type Pos2 = [number, number];

export type Building = {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: string;
  /** Which facade family this block wears: 0 downtown glass, 1 midtown masonry, 2 outskirts stucco. */
  district: number;
};

/** Solid box. `base`/`top` gate collision by altitude, so cars pass under decks and land on roofs. */
export type AABB = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  base: number;
  top: number;
};

/** A drivable slope. `kicker` curves up to a sharp lip and launches; `grade` eases onto a deck. */
export type Ramp = {
  x: number;
  z: number;
  /** Yaw the ramp climbs toward; 0 is +z. */
  yaw: number;
  length: number;
  width: number;
  height: number;
  kind: "kicker" | "grade";
  /** Ceiling on the climb rate this lip may convert into a launch; defaults to the car's own cap. */
  launch?: number;
};

/** Flat elevated slab. Never solid — cars drive underneath and land on top. */
export type Deck = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
};

export type BoostPad = { x: number; z: number; y: number; yaw: number };

export type ParkedCar = { x: number; z: number; yaw: number; color: string };

/** A traffic car driving a straight road line forever, wrapping at the world edge. */
export type TrafficRoute = {
  axis: "x" | "z";
  /** Fixed coordinate of the lane: road centre offset to one side. */
  cross: number;
  direction: 1 | -1;
  speed: number;
  offset: number;
  color: string;
};

export type Place = { id: number; name: string; pos: Pos2; stop: Pos2 };

export type Order = { restaurantId: number; houseId: number };

export type City = {
  buildings: Building[];
  /** Every solid box in the world: buildings, storefronts, expressway pillars, deck guardrails. */
  buildingAABBs: AABB[];
  parks: Pos2[];
  restaurants: Place[];
  houses: Place[];
  spawns: { pos: Pos2; yaw: number }[];
  ramps: Ramp[];
  decks: Deck[];
  pillars: AABB[];
  rails: AABB[];
  boostPads: BoostPad[];
  parkedCars: ParkedCar[];
  trafficRoutes: TrafficRoute[];
  collisionGrid: SpatialGrid;
};

const restaurantNames = [
  "Taco Palace",
  "Burger Barn",
  "Pho Real",
  "Pizza Planet",
  "Sushi Express",
  "Curry Up",
  "Wing Kingdom",
  "Noodle Ninja",
  "Bagel Boss",
  "Kebab Kart",
  "Waffle Works",
  "Dumpling Depot",
  "Gyro Garage",
  "Ramen Rocket",
  "Chili Circuit",
  "Falafel Freeway",
  "Bao Boulevard",
  "Paella Pitstop",
  "Churro Chicane",
  "Poke Pitlane",
  "Satay Speedway",
  "Crepe Crossing",
  "Biryani Boost",
  "Arepa Autobahn",
];

const houseNames = [
  "Alex M.",
  "Sam K.",
  "Jordan P.",
  "Taylor R.",
  "Casey L.",
  "Morgan D.",
  "Riley S.",
  "Jamie W.",
  "Avery B.",
  "Quinn T.",
  "Parker N.",
  "Drew C.",
  "Skyler J.",
  "Reese H.",
  "Cameron V.",
  "Blake J.",
  "Emery A.",
  "Rowan G.",
  "Sasha P.",
  "Noel R.",
  "Harper L.",
  "Kai O.",
  "Logan F.",
  "Mila Z.",
  "Nico E.",
  "Oakley I.",
  "Peyton U.",
  "River Y.",
  "Sage X.",
  "Tatum Q.",
];

/** Downtown glass, midtown warm brick, outskirts pastel. */
const districtColors = [
  ["#6e89c7", "#57a7b8", "#7b71b6", "#4f93b5", "#55a99d"],
  ["#f0a35e", "#e6c66d", "#e77b67", "#c78f72", "#e2944f"],
  ["#edba78", "#9abf77", "#d98982", "#86b76d", "#d77d9c"],
] as const;

// Each 50-unit cell is road [0,14] then block [14,50]; block center sits at +32.
export const blockCenter = (index: number) =>
  -WORLD_HALF + ROAD_WIDTH + BLOCK_SIZE / 2 + index * PITCH;

const gridCenter = (v: number) =>
  blockCenter(
    Math.max(
      0,
      Math.min(GRID_SIZE - 1, Math.round((v + WORLD_HALF - ROAD_WIDTH - BLOCK_SIZE / 2) / PITCH)),
    ),
  );

/** Yaw that turns a place's +z front toward the street corner it sits in. */
export function outwardYaw([x, z]: Pos2) {
  return Math.atan2(Math.sign(x - gridCenter(x)) || 1, Math.sign(z - gridCenter(z)) || 1);
}

const SHELL_CELL = 1.5;

/**
 * Solid footprint of a width x depth shell drawn at `yaw`. A single axis-aligned box cannot follow
 * a 45 degree shell, so the footprint is tiled with small cells, each boxed.
 */
export function yawedShellColliders(
  [x, z]: Pos2,
  yaw: number,
  width: number,
  depth: number,
  top: number,
): AABB[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const columns = Math.ceil(width / SHELL_CELL);
  const rows = Math.ceil(depth / SHELL_CELL);
  const cellWidth = width / columns;
  const cellDepth = depth / rows;
  // Boxes overlap by a hair: collision tests are strict, so shared edges would leave seams.
  const ex = (Math.abs(c) * cellWidth + Math.abs(s) * cellDepth) / 2 + 0.01;
  const ez = (Math.abs(s) * cellWidth + Math.abs(c) * cellDepth) / 2 + 0.01;
  const boxes: AABB[] = [];

  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const lx = (column + 0.5) * cellWidth - width / 2;
      const lz = (row + 0.5) * cellDepth - depth / 2;
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      boxes.push({ minX: wx - ex, maxX: wx + ex, minZ: wz - ez, maxZ: wz + ez, base: 0, top });
    }
  }

  return boxes;
}

export const roadCenter = (index: number) => -WORLD_HALF + index * PITCH + ROAD_WIDTH / 2;

/** Short waterfront rails close each street; the stretches between streets stay landscaped. */
export const COAST_ROAD_ENDS: AABB[] = Array.from({ length: GRID_SIZE }, (_, index) =>
  [-1, 1].flatMap((side) => {
    const edge = side * (WORLD_HALF - 2.75);
    const cross = roadCenter(index);
    const half = ROAD_WIDTH / 2 - 0.3;

    return [
      {
        minX: edge - 0.22,
        maxX: edge + 0.22,
        minZ: cross - half,
        maxZ: cross + half,
        base: 0,
        top: 1.25,
      },
      {
        minX: cross - half,
        maxX: cross + half,
        minZ: edge - 0.22,
        maxZ: edge + 0.22,
        base: 0,
        top: 1.25,
      },
    ];
  }),
).flat();

/**
 * Authored superblocks break up the grid; their interiors are reserved before any scattering.
 * Each one is centred on a crossroads, so its two centre streets must stay free of expressways.
 */
export const CITY_ZONES = [
  {
    id: "festival",
    name: "SUNSET FAIR",
    x: blockCenter(1) + 25,
    z: blockCenter(7) + 25,
    half: 43,
    /** Whether the plaza keeps an open drift circuit; launch lanes replace it otherwise. */
    ring: true,
    color: "#ff668c",
    model: "ferris",
    radius: 13,
    height: 33,
  },
  {
    id: "harbor",
    name: "LIGHTHOUSE POINT",
    x: blockCenter(0) + 25,
    z: blockCenter(14) + 25,
    half: 43,
    ring: true,
    color: "#51dfdb",
    model: "lighthouse",
    radius: 5,
    height: 36,
  },
  {
    id: "skyline",
    name: "ROCKET PLAZA",
    x: blockCenter(10) + 25,
    z: blockCenter(9) + 25,
    half: 43,
    ring: true,
    color: "#b79cff",
    model: "rocket",
    radius: 7,
    height: 72,
  },
  {
    id: "freight",
    name: "FREIGHT YARD",
    x: blockCenter(16) + 25,
    z: blockCenter(2) + 25,
    half: 43,
    ring: false,
    color: "#ffab54",
    model: "crane",
    radius: 7,
    height: 38,
  },
  {
    id: "stunt",
    name: "TURBO PARK",
    x: blockCenter(13) + 25,
    z: blockCenter(16) + 25,
    half: 43,
    ring: true,
    color: "#cafa54",
    model: null,
    radius: 0,
    height: 0,
  },
  {
    id: "megaramp",
    name: "SKY JUMP",
    x: blockCenter(6) + 25,
    z: blockCenter(16) + 25,
    half: 43,
    ring: false,
    color: "#ff5fd2",
    model: null,
    radius: 0,
    height: 0,
  },
  {
    id: "bowl",
    name: "DRIFT BOWL",
    x: blockCenter(5) + 25,
    z: blockCenter(11) + 25,
    half: 43,
    ring: true,
    color: "#ffd400",
    model: null,
    radius: 0,
    height: 0,
  },
] as const;

/** Sky Jump's paired mega kickers: each launches across the plaza onto the other's slope. */
export const MEGA_RAMP = { offset: 27, length: 24, width: 13, height: 6, launch: 29, pad: 48 };

/** Tangential boost strips around Drift Bowl's ring sling a held drift round the circuit. */
const BOWL_PADS = { count: 6, radius: 28 };

export const JUMP_GATES = ["stunt", "freight"].flatMap((id) =>
  CITY_ZONES.flatMap((zone) => (zone.id === id ? [jumpGatePosition(zone)] : [])),
);

export type CityZone = (typeof CITY_ZONES)[number];

export const zoneAt = (x: number, z: number, margin = 0) =>
  CITY_ZONES.find(
    (zone) =>
      Math.abs(x - zone.x) < zone.half + margin && Math.abs(z - zone.z) < zone.half + margin,
  );

/** A coastal low-rise ring, a glass skyline in the middle, and a warm warehouse quarter between. */
function districtAt(gx: number, gz: number) {
  if (gx < 4 || gz > 15 || gx > GRID_SIZE - 3 || gz < 2) {
    return 2;
  }

  return gx >= 7 && gx <= 13 && gz >= 5 && gz <= 12 ? 0 : 1;
}

const districtBuilding = [
  { park: 0.07, count: 3, size: 13, spread: 11, base: 24, rise: 32 },
  { park: 0.16, count: 4, size: 10, spread: 10, base: 13, rise: 24 },
  { park: 0.26, count: 4, size: 8, spread: 9, base: 7, rise: 12 },
] as const;

/**
 * Highest drivable surface under a car sitting at `height`. Surfaces more than STEP_UP above the
 * car are ignored, which is what lets a deck be a road from on top and a ceiling from below.
 */
export function groundHeightAt(
  city: City,
  x: number,
  z: number,
  height: number,
  stepUp = STEP_UP,
): number {
  const limit = height + stepUp;
  let best = 0;

  for (const ramp of city.ramps) {
    const surface = rampSurface(ramp, x, z);

    if (surface !== undefined && surface > best && surface <= limit) {
      best = surface;
    }
  }

  for (const deck of city.decks) {
    if (
      deck.height > best &&
      deck.height <= limit &&
      x > deck.minX &&
      x < deck.maxX &&
      z > deck.minZ &&
      z < deck.maxZ
    ) {
      best = deck.height;
    }
  }

  const candidateCount = queryRange(city.collisionGrid, x, z, x, z, collisionCandidates);

  for (let index = 0; index < candidateCount; index++) {
    const box = city.buildingAABBs[collisionCandidates[index]];

    if (
      box.top > best &&
      box.top <= limit &&
      x > box.minX &&
      x < box.maxX &&
      z > box.minZ &&
      z < box.maxZ
    ) {
      best = box.top;
    }
  }

  return best;
}

export const SOLID_MARGIN = 2;

export const CAR_BOUNDARY = WORLD_HALF - 5;

const collisionCandidates: number[] = [];

/** True when a car whose wheels sit at `height` cannot occupy this spot. */
export function blocked(city: City, x: number, z: number, height: number): boolean {
  if (Math.abs(x) > CAR_BOUNDARY || Math.abs(z) > CAR_BOUNDARY) {
    return true;
  }

  for (const ramp of city.ramps) {
    if (rampBlocks(ramp, x, z, height, STEP_UP)) {
      return true;
    }
  }

  const candidateCount = queryRange(
    city.collisionGrid,
    x - SOLID_MARGIN,
    z - SOLID_MARGIN,
    x + SOLID_MARGIN,
    z + SOLID_MARGIN,
    collisionCandidates,
  );

  for (let index = 0; index < candidateCount; index++) {
    const box = city.buildingAABBs[collisionCandidates[index]];

    if (
      height < box.top - 0.6 &&
      height > box.base - 1.4 &&
      x > box.minX - SOLID_MARGIN &&
      x < box.maxX + SOLID_MARGIN &&
      z > box.minZ - SOLID_MARGIN &&
      z < box.maxZ + SOLID_MARGIN
    ) {
      return true;
    }
  }

  return false;
}

/** Fraction of a move reachable without skipping a thin wall or a ramp's side face. */
export function safeTravel(
  city: City,
  x: number,
  z: number,
  dx: number,
  dz: number,
  height: number,
  followsGround?: boolean,
): number {
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.75);
  const grounded = followsGround ?? Math.abs(groundHeightAt(city, x, z, height, 0) - height) < 0.05;
  let sweepHeight = height;

  for (let step = 1; step <= steps; step++) {
    const t = step / steps;

    const nextX = x + dx * t;
    const nextZ = z + dz * t;

    if (blocked(city, nextX, nextZ, sweepHeight)) {
      return (step - 1) / steps;
    }

    // Grounded uphill motion follows the visible slope during the sweep. Hold
    // the lip height after leaving it; airborne motion keeps its own altitude.
    if (grounded) {
      sweepHeight = Math.max(sweepHeight, groundHeightAt(city, nextX, nextZ, sweepHeight));
    }
  }

  return 1;
}

/** True near any elevated structure — used to keep trees and props out of the expressway. */
export function nearExpressway(
  structures: RoadStructures,
  x: number,
  z: number,
  margin: number,
): boolean {
  for (const deck of structures.decks) {
    if (
      x > deck.minX - margin &&
      x < deck.maxX + margin &&
      z > deck.minZ - margin &&
      z < deck.maxZ + margin
    ) {
      return true;
    }
  }

  for (const ramp of structures.ramps) {
    if (ramp.kind === "grade" && Math.hypot(x - ramp.x, z - ramp.z) < ramp.length / 2 + margin) {
      return true;
    }
  }

  return false;
}

type ExpresswaySpec = {
  axis: "x" | "z";
  road: number;
  height: number;
  from: number;
  to: number;
  /** Cross street carrying the mid-route on-ramp, and which side it climbs from. */
  sideRoad: number;
  sideFrom: -1 | 1;
};

/**
 * Four stacked expressways at distinct heights, so every crossing is an overpass: the west and east
 * runs (11, 15) pass under the harbor line (19), and the skyway (24) clears the east run.
 * Approach ramps never cross another deck; `test/shared/expressways.test.ts` drives every one.
 */
export const EXPRESSWAYS: readonly ExpresswaySpec[] = [
  { axis: "z", road: 5, height: 11, from: 0, to: GRID_SIZE - 1, sideRoad: 10, sideFrom: -1 },
  { axis: "x", road: 13, height: 19, from: 0, to: GRID_SIZE - 1, sideRoad: 9, sideFrom: -1 },
  { axis: "z", road: 15, height: 15, from: 2, to: GRID_SIZE - 3, sideRoad: 9, sideFrom: 1 },
  { axis: "x", road: 6, height: 24, from: 6, to: GRID_SIZE - 2, sideRoad: 12, sideFrom: 1 },
];

function buildExpressways() {
  const ramps: Ramp[] = [];
  const decks: Deck[] = [];
  const pillars: AABB[] = [];
  const rails: AABB[] = [];
  const boostPads: BoostPad[] = [];

  for (const spec of EXPRESSWAYS) {
    const cross = roadCenter(spec.road);
    const alongYaw = spec.axis === "x" ? Math.PI / 2 : 0;
    const at = (u: number): Pos2 => (spec.axis === "x" ? [u, cross] : [cross, u]);

    const span = (a: number, b: number, half: number) =>
      spec.axis === "x"
        ? { minX: a, maxX: b, minZ: cross - half, maxZ: cross + half }
        : { minX: cross - half, maxX: cross + half, minZ: a, maxZ: b };

    const rampLength = Math.round(spec.height * 6.4);

    const start = roadCenter(spec.from);
    const end = roadCenter(spec.to);

    const deckStart = start + rampLength;
    const deckEnd = end - rampLength;

    const [entryX, entryZ] = at(start + rampLength / 2);
    ramps.push({
      x: entryX,
      z: entryZ,
      yaw: alongYaw,
      length: rampLength,
      width: DECK_HALF * 2,
      height: spec.height,
      kind: "grade",
    });
    const [exitX, exitZ] = at(end - rampLength / 2);
    ramps.push({
      x: exitX,
      z: exitZ,
      yaw: alongYaw + Math.PI,
      length: rampLength,
      width: DECK_HALF * 2,
      height: spec.height,
      kind: "grade",
    });
    decks.push({ ...span(deckStart, deckEnd, DECK_HALF), height: spec.height });

    // Mid-route on-ramp climbing off a cross street onto the side of the deck.
    const sideLength = Math.round(spec.height * 5);
    const junction = roadCenter(spec.sideRoad);
    const sideOffset = spec.sideFrom * (DECK_HALF + sideLength / 2);

    const [sideX, sideZ] =
      spec.axis === "z" ? [cross + sideOffset, junction] : [junction, cross + sideOffset];

    ramps.push({
      x: sideX,
      z: sideZ,
      yaw:
        spec.axis === "z"
          ? spec.sideFrom < 0
            ? Math.PI / 2
            : -Math.PI / 2
          : spec.sideFrom < 0
            ? 0
            : Math.PI,
      length: sideLength,
      width: ROAD_WIDTH - 2,
      height: spec.height,
      kind: "grade",
    });

    for (let u = deckStart + PITCH; u < deckEnd - 10; u += PITCH * 2) {
      const [px, pz] = at(u);
      pillars.push({
        minX: px - 1.2,
        maxX: px + 1.2,
        minZ: pz - 1.2,
        maxZ: pz + 1.2,
        base: 0,
        top: spec.height,
      });
    }

    // Guardrails in segments, with gaps at the junction and every 160 units for jump-offs.
    const SEGMENT = 10;

    for (let u = deckStart; u < deckEnd - 0.5; u += SEGMENT) {
      const segmentEnd = Math.min(u + SEGMENT - 0.6, deckEnd);
      const mid = (u + segmentEnd) / 2;

      if (Math.abs(mid - junction) < DECK_HALF + 9) {
        continue;
      }

      if (Math.abs(((mid - deckStart) % 160) - 80) < 14) {
        continue;
      }

      for (const side of [-1, 1] as const) {
        const edge = cross + side * (DECK_HALF - RAMP_BARRIER_WIDTH / 2);
        rails.push(
          spec.axis === "x"
            ? {
                minX: u,
                maxX: segmentEnd,
                minZ: edge - RAMP_BARRIER_WIDTH / 2,
                maxZ: edge + RAMP_BARRIER_WIDTH / 2,
                base: spec.height,
                top: spec.height + RAMP_BARRIER_HEIGHT,
              }
            : {
                minX: edge - RAMP_BARRIER_WIDTH / 2,
                maxX: edge + RAMP_BARRIER_WIDTH / 2,
                minZ: u,
                maxZ: segmentEnd,
                base: spec.height,
                top: spec.height + RAMP_BARRIER_HEIGHT,
              },
        );
      }
    }

    for (let u = deckStart + 45; u < deckEnd; u += 135) {
      const [px, pz] = at(u);
      boostPads.push({ x: px, z: pz, y: spec.height, yaw: alongYaw });
    }
  }

  // Paired columns leave a lane beneath each raised approach. Avoid cross streets
  // and let the same boxes drive both their rendering and their collision.
  for (const ramp of ramps) {
    const alongX = Math.abs(Math.sin(ramp.yaw)) > 0.5;

    for (let along = -ramp.length / 2 + 14; along < ramp.length / 2 - 5; along += 18) {
      const t = along / ramp.length + 0.5;
      const top = rampUnderside(ramp, t);

      if (top < 2.8) {
        continue;
      }

      const x = ramp.x + Math.sin(ramp.yaw) * along;
      const z = ramp.z + Math.cos(ramp.yaw) * along;
      const roadAlong = alongX ? x : z;

      if (
        Array.from({ length: GRID_SIZE }, (_, i) => roadCenter(i)).some(
          (centre) => Math.abs(roadAlong - centre) < ROAD_WIDTH / 2 + 3,
        )
      ) {
        continue;
      }

      for (const side of [-1, 1]) {
        const across = side * (ramp.width / 2 - 0.7);
        const px = x + Math.cos(ramp.yaw) * across;
        const pz = z - Math.sin(ramp.yaw) * across;
        pillars.push({
          minX: px - 0.45,
          maxX: px + 0.45,
          minZ: pz - 0.45,
          maxZ: pz + 0.45,
          base: 0,
          top,
        });
      }
    }
  }

  // Drop any pillar that would spear a deck or ramp running below it.
  const standing = pillars.filter(
    (pillar) =>
      !decks.some(
        (deck) =>
          deck.height < pillar.top - 1 &&
          pillar.maxX + 4 > deck.minX &&
          pillar.minX - 4 < deck.maxX &&
          pillar.maxZ + 4 > deck.minZ &&
          pillar.minZ - 4 < deck.maxZ,
      ) &&
      !ramps.some((ramp) => {
        if (ramp.height >= pillar.top) {
          return false;
        }

        const surface = rampSurface(
          ramp,
          (pillar.minX + pillar.maxX) / 2,
          (pillar.minZ + pillar.maxZ) / 2,
        );

        return surface !== undefined && surface > 1;
      }),
  );

  return { ramps, decks, pillars: standing, rails, boostPads };
}

interface RoadStructures {
  ramps: Ramp[];
  decks: Deck[];
}

interface PlaceCorner {
  pos: Pos2;
  stops: Pos2[];
}

/** Seeded jump ramps on the street grid, each with a boost strip on its approach. */
function scatterStunts(seed: number, structures: RoadStructures) {
  const random = mulberry32(seed ^ 0x2b3c1d);
  const kickers: Ramp[] = [];
  const boostPads: BoostPad[] = [];

  const clear = (x: number, z: number, margin: number) => {
    // Reserve the starting grid and its braking space, just like parking and traffic do.
    if (
      Math.abs(z - roadCenter(SPAWN_ROAD)) < 4 + margin &&
      x > -WORLD_HALF + 34 - margin &&
      x < -WORLD_HALF + 116 + margin
    ) {
      return false;
    }

    return !nearExpressway(structures, x, z, margin);
  };

  const onRoad = () => {
    const alongZ = random() < 0.5;
    const cross = roadCenter(randomInt(random, GRID_SIZE));
    const u = blockCenter(randomInt(random, GRID_SIZE)) + (random() - 0.5) * BLOCK_SIZE * 0.6;
    const yaw = (alongZ ? 0 : Math.PI / 2) + (random() < 0.5 ? 0 : Math.PI);

    return { x: alongZ ? cross : u, z: alongZ ? u : cross, yaw };
  };

  for (let attempt = 0; attempt < 900 && kickers.length < 52; attempt++) {
    const { x, z, yaw } = onRoad();

    if (zoneAt(x, z, 20)) {
      continue;
    }

    if (!clear(x, z, 26)) {
      continue;
    }

    if (kickers.some((k) => Math.hypot(k.x - x, k.z - z) < 74)) {
      continue;
    }

    kickers.push({
      x,
      z,
      yaw,
      length: 10,
      width: 9.5,
      height: 2.8,
      kind: "kicker",
    });
    boostPads.push({
      x: x - Math.sin(yaw) * 15,
      z: z - Math.cos(yaw) * 15,
      y: 0,
      yaw,
    });
  }

  for (let attempt = 0; attempt < 900 && boostPads.length < 110; attempt++) {
    const { x, z, yaw } = onRoad();

    if (zoneAt(x, z, 20)) {
      continue;
    }

    if (!clear(x, z, 12)) {
      continue;
    }

    if (kickers.some((k) => Math.hypot(k.x - x, k.z - z) < 26)) {
      continue;
    }

    if (boostPads.some((p) => Math.hypot(p.x - x, p.z - z) < 44)) {
      continue;
    }

    boostPads.push({ x, z, y: 0, yaw });
  }

  return { kickers, boostPads };
}

const carColors = [
  "#d9412f",
  "#2f6fd0",
  "#e8e3d8",
  "#31333a",
  "#3f9e63",
  "#e0a52c",
  "#8a5fc0",
  "#c8ccd2",
  "#7d4a2b",
  "#2aa8b0",
];

/** True when an expressway deck or approach ramp runs along this road line. */
function roadHasStructure(structures: RoadStructures, axis: "x" | "z", cross: number) {
  for (const deck of structures.decks) {
    const alongX = deck.maxX - deck.minX > deck.maxZ - deck.minZ;

    if (alongX !== (axis === "x")) {
      continue;
    }

    const mid = alongX ? (deck.minZ + deck.maxZ) / 2 : (deck.minX + deck.maxX) / 2;

    if (Math.abs(mid - cross) < ROAD_WIDTH) {
      return true;
    }
  }

  for (const ramp of structures.ramps) {
    const alongX = Math.abs(Math.sin(ramp.yaw)) > 0.5;

    if (alongX !== (axis === "x")) {
      continue;
    }

    if (Math.abs((alongX ? ramp.z : ramp.x) - cross) < ROAD_WIDTH) {
      return true;
    }
  }

  return false;
}

/** Road line carrying the starting grid: kept free of parking and traffic so launches are clean. */
const SPAWN_ROAD = 3;

/** Kerb parking claims one side of a road line; the moving lane sits on the other. */
const PARKING_OFFSET = 4.5;

const TRAFFIC_LANE_OFFSET = 2.6;

const parkingSide = (roadIndex: number) => (roadIndex % 2 ? 1 : -1);

const isSpawnRoad = (axis: "x" | "z", roadIndex: number) =>
  axis === "x" && roadIndex === SPAWN_ROAD;

const PARKED_CAR_HALF_LENGTH = 2.3;

const PARKED_CAR_HALF_WIDTH = 1.25;

/** A lane of moving traffic on every ordinary road line — the streets should look inhabited. */
function buildTraffic(seed: number, structures: RoadStructures): TrafficRoute[] {
  const random = mulberry32(seed ^ 0x1c0ffee);
  const routes: TrafficRoute[] = [];

  for (const axis of ["x", "z"] as const) {
    for (let i = 0; i < GRID_SIZE; i++) {
      const road = roadCenter(i);

      if (isSpawnRoad(axis, i) || roadHasStructure(structures, axis, road)) {
        continue;
      }

      // Straight traffic cannot turn around the landmark islands; keep it on through streets.
      if (
        CITY_ZONES.some((zone) => Math.abs((axis === "x" ? zone.z : zone.x) - road) < zone.half)
      ) {
        continue;
      }

      const direction = i % 2 ? 1 : -1;

      for (let n = 0; n < 2; n++) {
        routes.push({
          axis,
          cross: road - parkingSide(i) * TRAFFIC_LANE_OFFSET,
          direction,
          speed: 11 + random() * 9,
          offset: (random() * 2 - 1) * WORLD_HALF,
          color: carColors[randomInt(random, carColors.length)],
        });
      }
    }
  }

  return routes;
}

/** The stretch of street a kicker throws cars onto: parked cars there would turn every jump into a crash. */
function inLandingStrip(ramp: Ramp, x: number, z: number) {
  if (ramp.kind !== "kicker") {
    return false;
  }

  const { along, across } = toLocalFrame(x, z, ramp.x, ramp.z, ramp.yaw);
  const reach = ramp.length / 2 + (ramp.launch ?? 20) * ramp.height * 0.7 + 18;

  return along > 0 && along < reach && Math.abs(across) < ramp.width / 2 + 3;
}

/** Kerb parking down one side of each road line, skipping anything a driver has to reach. */
function buildParking(
  seed: number,
  structures: RoadStructures,
  ramps: Ramp[],
  boostPads: BoostPad[],
  stops: Pos2[],
): ParkedCar[] {
  const random = mulberry32(seed ^ 0x7a12b);
  const cars: ParkedCar[] = [];

  const slots = [-10, -3, 4, 11];

  const addRoadSlots = (axis: "x" | "z", cross: number) => {
    for (let j = 0; j < GRID_SIZE; j++) {
      for (const slot of slots) {
        if (random() < 0.35) {
          continue;
        }

        const along = blockCenter(j) + slot;

        const x = axis === "x" ? along : cross;
        const z = axis === "x" ? cross : along;

        if (zoneAt(x, z, 6)) {
          continue;
        }

        if (stops.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 10)) {
          continue;
        }

        if (ramps.some((r) => Math.hypot(r.x - x, r.z - z) < r.length / 2 + 10)) {
          continue;
        }

        if (boostPads.some((p) => Math.hypot(p.x - x, p.z - z) < 8)) {
          continue;
        }

        if (ramps.some((ramp) => inLandingStrip(ramp, x, z))) {
          continue;
        }

        cars.push({
          x,
          z,
          yaw: axis === "x" ? Math.PI / 2 : 0,
          color: carColors[randomInt(random, carColors.length)],
        });
      }
    }
  };

  for (const axis of ["x", "z"] as const) {
    for (let i = 0; i < GRID_SIZE; i++) {
      const road = roadCenter(i);

      if (isSpawnRoad(axis, i) || roadHasStructure(structures, axis, road)) {
        continue;
      }

      const cross = road + parkingSide(i) * PARKING_OFFSET;

      addRoadSlots(axis, cross);
    }
  }

  return cars;
}

export function generateCity(seed: number): City {
  const random = mulberry32(seed);
  const structures = buildExpressways();
  const stunts = scatterStunts(seed, structures);

  // Two authored cross-block launches, with long clear run-ups and landing zones.
  // They sit between traffic lanes, so drivers choose the shortcut rather than being forced onto it.
  for (const [x, z] of JUMP_GATES) {
    for (const direction of [-1, 1]) {
      stunts.kickers.push({
        x,
        z: z - direction * 18,
        yaw: direction === 1 ? 0 : Math.PI,
        length: 14,
        width: 11,
        height: 3.8,
        kind: "kicker",
      });
      stunts.boostPads.push({
        x,
        z: z - direction * 35,
        y: 0,
        yaw: direction === 1 ? 0 : Math.PI,
      });
    }
  }

  // Sky Jump: two mega kickers whose lips face each other across the plaza. Each slope is the
  // other's landing, and a launch allowance above the car's normal cap is what makes the flight huge.
  for (const zone of CITY_ZONES) {
    if (zone.id === "megaramp") {
      for (const direction of [-1, 1]) {
        const yaw = direction === 1 ? 0 : Math.PI;
        stunts.kickers.push({
          x: zone.x,
          z: zone.z - direction * MEGA_RAMP.offset,
          yaw,
          length: MEGA_RAMP.length,
          width: MEGA_RAMP.width,
          height: MEGA_RAMP.height,
          kind: "kicker",
          launch: MEGA_RAMP.launch,
        });
        stunts.boostPads.push({ x: zone.x, z: zone.z - direction * MEGA_RAMP.pad, y: 0, yaw });
      }
    }

    if (zone.id === "bowl") {
      for (let index = 0; index < BOWL_PADS.count; index++) {
        const angle = (index / BOWL_PADS.count) * Math.PI * 2;
        stunts.boostPads.push({
          x: zone.x + Math.cos(angle) * BOWL_PADS.radius,
          z: zone.z + Math.sin(angle) * BOWL_PADS.radius,
          y: 0,
          // Counter-clockwise tangent: (sin yaw, cos yaw) = (-sin angle, cos angle).
          yaw: -angle,
        });
      }
    }
  }

  const ramps = [...structures.ramps, ...stunts.kickers];
  const boostPads = [...structures.boostPads, ...stunts.boostPads];

  // A curbside stop only works if a car can actually park on it: inside the drivable bounds, off
  // every ramp wedge, and clear of the expressway columns.
  const usableStop = ([x, z]: Pos2) =>
    Math.abs(x) < WORLD_HALF - 4 &&
    Math.abs(z) < WORLD_HALF - 4 &&
    !ramps.some((ramp) => (rampSurface(ramp, x, z) ?? 0) > 0.4) &&
    !structures.pillars.some(
      (pillar) =>
        Math.abs(x - (pillar.minX + pillar.maxX) / 2) < 6 &&
        Math.abs(z - (pillar.minZ + pillar.maxZ) / 2) < 6,
    );

  // Places pull from their own random stream so buildings can avoid their footprints.
  // Positions sit just inside block corners, adjacent to the surrounding roads.
  const corners: PlaceCorner[] = [];

  for (let x = 0; x < GRID_SIZE; x++) {
    for (let z = 0; z < GRID_SIZE; z++) {
      if (zoneAt(blockCenter(x), blockCenter(z))) {
        continue;
      }

      const cx = blockCenter(x);
      const cz = blockCenter(z);
      const edge = BLOCK_SIZE / 2 - 5;

      // Just beyond the curb, so the storefront stays inside the 10m delivery radius.
      const lane = BLOCK_SIZE / 2 + ROAD_WIDTH / 4;

      for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        const pos: Pos2 = [cx + sx * edge, cz + sz * edge];

        const stops = (
          [
            [cx + sx * lane, cz + sz * edge],
            [cx + sx * edge, cz + sz * lane],
          ] satisfies Pos2[]
        ).filter(usableStop);

        if (stops.length) {
          corners.push({ pos, stops });
        }
      }
    }
  }

  const placeRandom = mulberry32(seed ^ 0x9e3779b9);

  const takePlace = (id: number) => {
    // Most destinations frame the landmarks, encouraging routes through the authored districts.
    // A few stay city-wide so each seed still offers different delivery runs.
    if (id >= 10) {
      return corners.splice(randomInt(placeRandom, corners.length), 1)[0];
    }

    const zone = CITY_ZONES[id % CITY_ZONES.length];

    const candidates = corners
      .map((corner, index) => ({
        index,
        distance: Math.hypot(corner.pos[0] - zone.x, corner.pos[1] - zone.z),
      }))
      .toSorted((a, b) => a.distance - b.distance)
      .slice(0, 12);

    return corners.splice(candidates[randomInt(placeRandom, candidates.length)].index, 1)[0];
  };

  const makePlace = (name: string, id: number): Place => {
    const corner = takePlace(id);

    return {
      id,
      name,
      pos: corner.pos,
      stop: corner.stops[id % corner.stops.length],
    };
  };

  const restaurants = restaurantNames.map(makePlace);
  const houses = houseNames.map(makePlace);
  const placePoints: Pos2[] = [...restaurants, ...houses].map((p) => p.pos);

  const buildings: Building[] = [];
  const parks: Pos2[] = [];

  const addBlockBuildings = (gx: number, gz: number) => {
    const cx = blockCenter(gx);
    const cz = blockCenter(gz);

    if (zoneAt(cx, cz)) {
      return;
    }

    const district = districtAt(gx, gz);
    const outline = districtBuilding[district];

    if (random() < outline.park) {
      parks.push([cx, cz]);

      return;
    }

    const count = 1 + randomInt(random, outline.count);

    for (let n = 0; n < count; n++) {
      const w = outline.size + random() * outline.spread;
      const d = outline.size + random() * outline.spread;

      let placed = false;

      for (let attempt = 0; attempt < 8 && !placed; attempt++) {
        const x = cx + (random() - 0.5) * (BLOCK_SIZE - w - 3);
        const z = cz + (random() - 0.5) * (BLOCK_SIZE - d - 3);

        if (
          placePoints.some(
            ([px, pz]) => Math.abs(px - x) < w / 2 + 6 && Math.abs(pz - z) < d / 2 + 6,
          )
        ) {
          continue;
        }

        const palette = districtColors[district];
        buildings.push({
          x,
          z,
          w,
          d,
          h: outline.base + random() * outline.rise,
          color: palette[randomInt(random, palette.length)],
          district,
        });
        placed = true;
      }
    }
  };

  for (let gx = 0; gx < GRID_SIZE; gx++) {
    for (let gz = 0; gz < GRID_SIZE; gz++) {
      addBlockBuildings(gx, gz);
    }
  }

  const buildingAABBs: AABB[] = buildings.map(({ x, z, w, d, h }) => ({
    minX: x - w / 2,
    maxX: x + w / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
    base: 0,
    top: h,
  }));

  // Restaurants (8.5×6, 5.2 tall) and houses (6×6, 5.1 tall) are solid too.
  for (const place of restaurants) {
    const model = storefrontModel(place.name);
    const [px, pz] = place.pos;

    if (model) {
      buildingAABBs.push(...modelColliders(model, px, pz, storefrontYaw(place)));
    } else {
      buildingAABBs.push(...yawedShellColliders(place.pos, outwardYaw(place.pos), 8.5, 6, 5.2));
    }
  }

  for (const place of houses) {
    buildingAABBs.push(...yawedShellColliders(place.pos, outwardYaw(place.pos), 6, 6, 5.1));
  }

  buildingAABBs.push(...structures.pillars, ...structures.rails, ...COAST_ROAD_ENDS);

  for (const zone of CITY_ZONES) {
    for (const side of [-1, 1]) {
      buildingAABBs.push({
        minX: zone.x + side * 8.5 - 0.5,
        maxX: zone.x + side * 8.5 + 0.5,
        minZ: zone.z - 43 - 0.65,
        maxZ: zone.z - 43 + 0.65,
        base: 0,
        top: 9.6,
      });
    }

    if (zone.radius) {
      buildingAABBs.push({
        minX: zone.x - zone.radius,
        maxX: zone.x + zone.radius,
        minZ: zone.z - zone.radius,
        maxZ: zone.z + zone.radius,
        base: 0,
        top: zone.height,
      });
    }
  }

  const parkedCars = buildParking(
    seed,
    structures,
    ramps,
    boostPads,
    [...restaurants, ...houses].map((p) => p.stop),
  );

  for (const position of JUMP_GATES) {
    buildingAABBs.push(...modelColliders("jump-gate", ...position));
  }

  // SOLID_MARGIN already covers the player's own half-width, so parked boxes are stored shrunk by
  // roughly that much: inflated again at collision time they land back on the real bodywork.
  const solidWidth = PARKED_CAR_HALF_WIDTH - 0.65;
  const solidLength = PARKED_CAR_HALF_LENGTH - 0.6;

  for (const car of parkedCars) {
    const halfX = car.yaw === 0 ? solidWidth : solidLength;
    const halfZ = car.yaw === 0 ? solidLength : solidWidth;
    buildingAABBs.push({
      minX: car.x - halfX,
      maxX: car.x + halfX,
      minZ: car.z - halfZ,
      maxZ: car.z + halfZ,
      base: 0,
      top: 1.7,
    });
  }

  return {
    buildings,
    parks,
    restaurants,
    houses,
    buildingAABBs,
    ramps,
    decks: structures.decks,
    pillars: structures.pillars,
    rails: structures.rails,
    boostPads,
    parkedCars,
    trafficRoutes: buildTraffic(seed, structures),
    collisionGrid: buildGrid(buildingAABBs),
    spawns: Array.from({ length: MAX_PLAYERS }, (_, i) => ({
      pos: [-WORLD_HALF + 40 + i * 10, roadCenter(SPAWN_ROAD)],
      yaw: Math.PI / 2,
    })),
  };
}

export function generateOrders(seed: number): Order[] {
  const random = mulberry32(seed ^ 0x51ed270b);
  const orders: Order[] = [];
  let previous = -1;

  for (let i = 0; i < 6; i++) {
    let restaurant = randomInt(random, restaurantNames.length);

    while (restaurant === previous) {
      restaurant = randomInt(random, restaurantNames.length);
    }

    previous = restaurant;
    orders.push({
      restaurantId: restaurant,
      houseId: randomInt(random, houseNames.length),
    });
  }

  return orders;
}
