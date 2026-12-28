import { ColliderDesc, RigidBodyDesc, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { SOLID_MARGIN } from "../../shared/city";
import { TRAFFIC_CONTACT_RADIUS } from "./arcade-rewards";
import { trafficCars, trafficMotion } from "./traffic";

export const LEAPFROG_HEIGHT = 1.1;

// Keep the scoring footprint separate from the full body used against
// other traffic, buildings and loose objects.
const TRAFFIC = 0x00040001;

type Participant = { body: RigidBody; index: number; vx: number; vz: number };

export type Impact = (nx: number, nz: number, speed: number, traffic?: boolean) => void;

export class TrafficContacts {
  private readonly pool: Participant[] = [];
  private readonly vector = { x: 0, y: 0, z: 0 };
  private count = 0;
  readonly hits = new Set<number>();

  private create(world: World) {
    const body = world.createRigidBody(
      RigidBodyDesc.dynamic()
        .enabledTranslations(true, false, true)
        .lockRotations()
        .setCcdEnabled(true)
        .setCanSleep(false),
    );

    // Preserve the swept radius used by leapfrogs and near-miss scoring.
    // Height is gated separately so a hop cannot bounce off a roof.
    world.createCollider(
      ColliderDesc.capsule(2, TRAFFIC_CONTACT_RADIUS - SOLID_MARGIN)
        .setMass(1)
        .setRestitution(0.26)
        .setFriction(0)
        .setCollisionGroups(TRAFFIC),
      body,
    );

    world.createCollider(
      ColliderDesc.cuboid(1.12, 0.65, 2.32)
        .setTranslation(0, 0.8, 0)
        .setMass(0)
        .setFriction(0.24)
        .setRestitution(0.18)
        .setCollisionGroups(0x00100019),
      body,
    );

    return { body, index: 0, vx: 0, vz: 0 };
  }

  prepare(world: World, x: number, z: number, height: number, flying: boolean, dt: number) {
    this.hits.clear();
    this.vector.y = 0;
    let count = 0;

    const contact = height < 2 && !(flying && height > LEAPFROG_HEIGHT);

    for (let i = 0; i < trafficCars.length; i++) {
      const car = trafficCars[i];

      if (Math.hypot(car.x - x, car.z - z) > 115) {
        continue;
      }

      const motion = trafficMotion[i];
      const entry = (this.pool[count] ??= this.create(world));
      count++;
      entry.index = i;
      entry.vx = motion.vx;
      entry.vz = motion.vz;
      entry.body.setEnabled(true);
      entry.body.collider(0).setCollisionGroups(contact ? TRAFFIC : 0);
      const sin = Math.sin(car.yaw);
      const cos = Math.cos(car.yaw);
      entry.body.setRotation(
        { x: 0, y: Math.sin(car.yaw / 2), z: 0, w: Math.cos(car.yaw / 2) },
        true,
      );
      // Brake for slower vehicles and yield to crossing traffic from the right.
      const speed = motion.vx * sin + motion.vz * cos;

      for (let j = 0; j < trafficCars.length; j++) {
        if (speed <= 1) {
          break;
        }

        if (i === j) {
          continue;
        }

        const other = trafficCars[j];
        const dx = other.x - car.x;
        const dz = other.z - car.z;
        const along = dx * sin + dz * cos;

        if (along < 4.7 || along > speed * 1.1 + 5) {
          continue;
        }

        const lateral = dx * cos - dz * sin;
        const incoming = trafficMotion[j];
        const closing = speed - incoming.vx * sin - incoming.vz * cos;

        if (closing <= 0) {
          continue;
        }

        const cross = incoming.vx * cos - incoming.vz * sin;

        if (Math.abs(lateral + (cross * along) / closing) > 2.4 || cross > 2) {
          continue;
        }

        const brake = Math.min(speed, 32 * dt);
        entry.vx -= brake * sin;
        entry.vz -= brake * cos;
        break;
      }

      // Traffic has already advanced to the end of this frame. Rewind only
      // the simulated interval, never the distance jumped by a route wrap.
      this.vector.x = car.x - motion.vx * dt;
      this.vector.z = car.z - motion.vz * dt;
      entry.body.setTranslation(this.vector, true);
      this.vector.x = entry.vx;
      this.vector.z = entry.vz;
      entry.body.setLinvel(this.vector, true);
    }

    for (let i = count; i < this.count; i++) {
      this.pool[i].body.setEnabled(false);
    }

    this.count = count;
  }

  report(
    world: World,
    cab: RigidBody,
    vx: number,
    vz: number,
    dx: number,
    dz: number,
    impact: Impact,
  ) {
    for (let i = 0; i < this.count; i++) {
      const entry = this.pool[i];
      const velocity = entry.body.linvel(this.vector);
      const beforeX = entry.vx;
      const beforeZ = entry.vz;
      entry.vx = velocity.x;
      entry.vz = velocity.z;

      if (Math.hypot(entry.vx - beforeX, entry.vz - beforeZ) < 0.0001) {
        continue;
      }

      let ix = 0;
      let iz = 0;
      // A pileup can push a car from both sides. Only credit its direct
      // manifold with the taxi when invalidating near misses.
      world.contactPair(cab.collider(0), entry.body.collider(0), (manifold, flipped) => {
        const normal = manifold.normal();

        for (let k = 0; k < manifold.numContacts(); k++) {
          const push = manifold.contactImpulse(k) * (flipped ? 1 : -1);
          ix += normal.x * push;
          iz += normal.z * push;
        }
      });
      const impulse = Math.hypot(ix, iz);

      if (impulse < 0.0001) {
        continue;
      }

      const nx = ix / impulse;
      const nz = iz / impulse;
      const closing = (beforeX - vx) * nx + (beforeZ - vz) * nz;
      this.hits.add(entry.index);
      dx -= ix;
      dz -= iz;

      if (closing >= 2) {
        const car = trafficCars[entry.index];
        const motion = trafficMotion[entry.index];
        const side = nx * Math.cos(car.yaw) - nz * Math.sin(car.yaw);
        motion.spin = Math.max(-5, Math.min(5, motion.spin - side * Math.min(1, closing / 30) * 4));
        impact(nx, nz, closing, true);
      }
    }

    const impulse = Math.hypot(dx, dz);

    if (impulse > 1) {
      impact(dx / impulse, dz / impulse, -(dx * vx + dz * vz) / impulse);
    }
  }

  finish() {
    for (let i = 0; i < this.count; i++) {
      const { index, body, vx, vz } = this.pool[i];

      const car = trafficCars[index];
      const motion = trafficMotion[index];

      if (Math.hypot(vx - motion.vx, vz - motion.vz) < 0.0001 && !this.hits.has(index)) {
        continue;
      }

      const position = body.translation(this.vector);
      motion.x += position.x - car.x;
      motion.z += position.z - car.z;
      car.x = position.x;
      car.z = position.z;
      motion.vx = vx;
      motion.vz = vz;
    }
  }
}
