import { ColliderDesc, RigidBodyDesc, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { SOLID_MARGIN } from "../../shared/city";
import { MAX_TRAFFIC_SWEEP, TRAFFIC_CONTACT_RADIUS } from "./arcade-rewards";
import { trafficCars, trafficMotion } from "./traffic";

export const LEAPFROG_HEIGHT = 1.1;

// Traffic only collides with the taxi. Its lane schedule can cross other
// routes and wrap at the waterfront without pushing the whole fleet around.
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

    return { body, index: 0, vx: 0, vz: 0 };
  }

  prepare(world: World, x: number, z: number, height: number, flying: boolean, dt: number) {
    this.hits.clear();
    this.vector.y = 0;
    let count = 0;

    if (height < 2 && !(flying && height > LEAPFROG_HEIGHT)) {
      for (let i = 0; i < trafficCars.length; i++) {
        const car = trafficCars[i];

        if (Math.hypot(car.x - x, car.z - z) > MAX_TRAFFIC_SWEEP + TRAFFIC_CONTACT_RADIUS) {
          continue;
        }

        const motion = trafficMotion[i];
        const entry = (this.pool[count] ??= this.create(world));
        count++;
        entry.index = i;
        entry.vx = motion.vx;
        entry.vz = motion.vz;
        entry.body.setEnabled(true);
        // Traffic has already advanced to the end of this frame. Rewind only
        // the simulated interval, never the distance jumped by a route wrap.
        this.vector.x = car.x - motion.vx * dt;
        this.vector.z = car.z - motion.vz * dt;
        entry.body.setTranslation(this.vector, true);
        this.vector.x = motion.vx;
        this.vector.z = motion.vz;
        entry.body.setLinvel(this.vector, true);
      }
    }

    for (let i = count; i < this.count; i++) {
      this.pool[i].body.setEnabled(false);
    }

    this.count = count;
  }

  // Each traffic body has the cab's mass and no other contacts. Its velocity
  // change is the opposite impulse, even during a simultaneous wall strike.
  report(vx: number, vz: number, dx: number, dz: number, impact: Impact) {
    for (let i = 0; i < this.count; i++) {
      const entry = this.pool[i];
      const velocity = entry.body.linvel(this.vector);
      const ix = entry.vx - velocity.x;
      const iz = entry.vz - velocity.z;
      const impulse = Math.hypot(ix, iz);

      if (impulse < 0.0001) {
        continue;
      }

      const nx = ix / impulse;
      const nz = iz / impulse;
      const closing = (entry.vx - vx) * nx + (entry.vz - vz) * nz;
      this.hits.add(entry.index);
      entry.vx = velocity.x;
      entry.vz = velocity.z;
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

      if (!this.hits.has(index)) {
        continue;
      }

      const car = trafficCars[index];
      const motion = trafficMotion[index];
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
