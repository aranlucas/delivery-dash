import { GRID_SIZE, blockCenter, roadCenter, zoneAt, type City } from "../../shared/city";
import { queryRange } from "../../shared/collision";
import { mulberry32 } from "../../shared/rng";
import { CROSSING_OFFSET, sidewalkHeight } from "./city/sidewalk";

export interface Approach {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Signed lateral escape distance relative to the actual travel vector, including reversing. */
export function dodgeDistance(x: number, z: number, vehicle: Approach) {
  const speed = Math.hypot(vehicle.vx, vehicle.vz);

  if (speed < 1.2) {
    return 0;
  }

  const dx = x - vehicle.x;
  const dz = z - vehicle.z;
  const along = (dx * vehicle.vx + dz * vehicle.vz) / speed;

  if (along < -1 || along > 3.1 + speed * 0.61) {
    return 0;
  }

  const lateral = (dx * vehicle.vz - dz * vehicle.vx) / speed;

  if (Math.abs(lateral) > 2.55) {
    return 0;
  }

  return (lateral < 0 ? -1 : 1) * Math.min(3.55, 4.1 - Math.abs(lateral));
}

const nearby: number[] = [];

function clear(city: City, x: number, z: number) {
  const grid = city.collisionGrid;
  const count = queryRange(grid, x - 0.32, z - 0.32, x + 0.32, z + 0.32, nearby);

  for (let i = 0; i < count; i++) {
    const box = grid.boxes[nearby[i]];

    if (
      box.base < 1.95 &&
      box.top > 0.24 &&
      x > box.minX - 0.32 &&
      x < box.maxX + 0.32 &&
      z > box.minZ - 0.32 &&
      z < box.maxZ + 0.32
    ) {
      return false;
    }
  }

  return true;
}

const flight = 0.59;
const gravity = 25;

export class Walker {
  x: number;
  z: number;
  yaw = 0;
  stride = 0;
  lift = 0;
  crouch = 0;
  alarm = 0;
  private elapsed = 0;
  private fromX = 0;
  private fromZ = 0;
  private toX = 0;
  private toZ = 0;
  private duration = flight;
  private progress: number;
  private heading: number;

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly alongX: boolean,
    readonly span: number,
    readonly style: number,
    readonly pace: number,
    phase: number,
  ) {
    this.progress = ((phase % 1) * 2 - 1) * span;
    this.heading = phase < 1 ? 1 : -1;
    this.x = cx + (alongX ? this.progress : 0);
    this.z = cz + (alongX ? 0 : this.progress);
    this.stride = phase * 12;
  }

  evade(city: City, vehicle: Approach) {
    if (this.alarm > 0) {
      return;
    }

    const distance = dodgeDistance(this.x, this.z, vehicle);

    if (!distance) {
      return;
    }

    const speed = Math.hypot(vehicle.vx, vehicle.vz);
    const acrossX = vehicle.vz / speed;
    const acrossZ = -vehicle.vx / speed;
    const lateral = (this.x - vehicle.x) * acrossX + (this.z - vehicle.z) * acrossZ;

    // If the nearest side is a wall, try crossing the path, then a shorter sidestep.
    for (let i = 0; i < 3; i++) {
      const step =
        i === 0
          ? distance
          : i === 1
            ? -Math.sign(distance) * (3.15 + Math.abs(lateral))
            : distance * 0.68;

      const dx = acrossX * step;
      const dz = acrossZ * step;

      if (
        !clear(city, this.x + dx, this.z + dz) ||
        !clear(city, this.x + dx * 0.5, this.z + dz * 0.5)
      ) {
        continue;
      }

      this.fromX = this.x;
      this.fromZ = this.z;
      this.toX = this.x + dx;
      this.toZ = this.z + dz;
      this.elapsed = 0;
      this.duration = Math.min(
        flight,
        Math.max(0.36, (Math.hypot(this.x - vehicle.x, this.z - vehicle.z) - 2.5) / speed),
      );
      this.alarm = this.duration + 0.64;
      this.yaw = Math.atan2(dx, dz);

      return;
    }
  }

  advance(dt: number, carX: number, carZ: number) {
    if (this.alarm > 0) {
      this.elapsed += dt;
      this.alarm = Math.max(0, this.alarm - dt);
      const t = Math.min(1, this.elapsed / this.duration);
      this.x = this.fromX + (this.toX - this.fromX) * t;
      this.z = this.fromZ + (this.toZ - this.fromZ) * t;
      this.lift = 0.5 * gravity * this.duration * this.duration * t * (1 - t);
      this.crouch = t < 1 ? 0 : Math.max(0, 0.22 - (this.elapsed - this.duration) * 1.4);

      return;
    }

    const tx = this.cx + (this.alongX ? this.progress : 0);
    const tz = this.cz + (this.alongX ? 0 : this.progress);
    const gap = Math.hypot(tx - this.x, tz - this.z);
    const speed = gap > 0.15 ? this.pace * 1.65 : this.pace;
    const dx = gap > 0.001 ? (tx - this.x) / gap : this.alongX ? this.heading : 0;
    const dz = gap > 0.001 ? (tz - this.z) / gap : this.alongX ? 0 : this.heading;
    const step = gap > 0.001 ? Math.min(speed * dt, gap) : speed * dt;
    const nextX = this.x + dx * step;
    const nextZ = this.z + dz * step;

    // Wait away from the bumper when a driver stops on the crossing.
    if (
      (nextX - carX) ** 2 + (nextZ - carZ) ** 2 < 9 &&
      (nextX - carX) ** 2 + (nextZ - carZ) ** 2 < (this.x - carX) ** 2 + (this.z - carZ) ** 2
    ) {
      return;
    }

    this.yaw = Math.atan2(dx, dz);
    this.x = nextX;
    this.z = nextZ;
    this.stride += step * 5.4;

    if (gap <= step + 0.001) {
      this.progress += this.heading * this.pace * dt;

      if (Math.abs(this.progress) >= this.span) {
        this.heading *= -1;
        this.progress = Math.sign(this.progress) * this.span;
      }
    }
  }
}

export function makeWalkers(city: City, seed: number) {
  const random = mulberry32(seed ^ 0x58ca);
  const people: Walker[] = [];

  function add(x: number, z: number, alongX: boolean, span: number) {
    if (zoneAt(x, z, 5)) {
      return;
    }

    for (let i = -span; i <= span; i += 0.75) {
      if (!clear(city, x + (alongX ? i : 0), z + (alongX ? 0 : i))) {
        return;
      }
    }

    people.push(
      new Walker(
        x,
        z,
        alongX,
        span,
        Math.floor(random() * 24),
        1.1 + random() * 0.72,
        random() * 2,
      ),
    );
  }

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      const x = blockCenter(i);
      const z = blockCenter(j);
      const rx = roadCenter(i);
      const rz = roadCenter(j);

      if (sidewalkHeight(x, z) > 0) {
        for (const side of [-1, 1]) {
          add(x, z + side * 17.91, true, 14.8);
          add(x + side * 17.91, z, false, 14.8);
        }
      }

      if (i > 0) {
        add(rx, rz + CROSSING_OFFSET, true, 7.1);

        if (j > 0) {
          add(rx, rz - CROSSING_OFFSET, true, 7.1);
        }
      }

      if (j > 0) {
        add(rx + CROSSING_OFFSET, rz, false, 7.1);

        if (i > 0) {
          add(rx - CROSSING_OFFSET, rz, false, 7.1);
        }
      }
    }
  }

  return people;
}
