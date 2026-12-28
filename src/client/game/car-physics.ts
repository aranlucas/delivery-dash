import { ColliderDesc, Ray, RigidBodyDesc, World, init } from "@dimforge/rapier3d-compat";
import {
  blocked,
  GRID_SIZE,
  blockCenter,
  zoneAt,
  CAR_BOUNDARY,
  SOLID_MARGIN,
  STEP_UP,
  WORLD_HALF,
  type City,
} from "../../shared/city";
import { RAMP_BARRIER_WIDTH, rampHeight } from "../../shared/ramps";
import { CAR_ORIGIN_HEIGHT } from "../../shared/vehicle";
import { CAR_SPECS, wheelPositions } from "./car-geometry";
import { useLab, atmosphere } from "./drive-lab";
import { TrafficContacts, type Impact } from "./impacts";
import { INNER_EDGE, WALK_HEIGHT } from "./city/sidewalk";
import { makeRampRibbonGeometry, makeRampGeometry } from "./ramp-geometry";

// This module loads with the lazy game session, before its first R3F frame.
await init();

const GRAVITY = 46;
const WHEELS = wheelPositions(CAR_SPECS.taxi);

// Leave enough droop for a wheel on the road while the opposite wheel is on a curb.
const SAG = 0.25;
const REST = CAR_ORIGIN_HEIGHT - CAR_SPECS.taxi.wheelRadius + SAG;

// Wheel rays see road surfaces and solids. Only solids stop the chassis,
// leaving the arcade landing rules in charge of deck and ramp transitions.
const ROAD = 0x0002000a;
const WHEELS_QUERY = 0x00020002;
const CHASSIS = 0x0001000d;
const SOLID = 0x0003001b;

type Pose = { x: number; z: number; yaw: number };

type PlanarVelocity = { x: number; y: number };

export type WheelInput = { engine: number; brake: number; steer: number; handbrake: boolean };

export class CarPhysics {
  readonly world = new World({ x: 0, y: -GRAVITY, z: 0 });
  private readonly cab = this.world.createRigidBody(
    RigidBodyDesc.dynamic()
      .enabledRotations(false, true, false)
      .setAngularDamping(0.6)
      .setCcdEnabled(true)
      .setCanSleep(false),
  );
  private readonly vehicle = this.world.createVehicleController(this.cab);
  private readonly position = { x: 0, y: 0, z: 0 };
  private readonly velocity = { x: 0, y: 0, z: 0 };
  private readonly rotation = { x: 0, y: 0, z: 0, w: 1 };
  private readonly impulse = { x: 0, y: 0, z: 0 };
  private readonly motion = { position: this.position, velocity: this.velocity };
  private readonly city: City;
  private readonly ray = new Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  readonly traffic = new TrafficContacts();
  private lastHeight: number | undefined;
  private rebound = 0;
  readonly wheelAngles = new Float32Array(4);
  steering = 0;
  heave = 0;

  constructor(city: City) {
    this.city = city;
    const { world, vehicle } = this;
    world.maxCcdSubsteps = 3;
    world.createCollider(
      ColliderDesc.cylinder(0.4, SOLID_MARGIN)
        .setTranslation(0, 0.2, 0)
        .setMass(1)
        .setFriction(0)
        .setRestitution(0.46)
        .setCollisionGroups(CHASSIS),
      this.cab,
    );
    vehicle.indexUpAxis = 1;
    vehicle.setIndexForwardAxis = 2;

    for (const [x, , z] of WHEELS) {
      const i = vehicle.numWheels();
      vehicle.addWheel(
        { x, y: 0, z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        REST,
        CAR_SPECS.taxi.wheelRadius,
      );
      vehicle.setWheelSuspensionStiffness(i, GRAVITY / (4 * SAG));
      vehicle.setWheelSuspensionCompression(i, 7);
      vehicle.setWheelSuspensionRelaxation(i, 5);
      vehicle.setWheelMaxSuspensionTravel(i, 0.32);
      vehicle.setWheelFrictionSlip(i, 3);
    }

    world.createCollider(
      ColliderDesc.cuboid(WORLD_HALF, 1, WORLD_HALF)
        .setTranslation(0, -1, 0)
        .setCollisionGroups(ROAD),
    );

    for (const deck of city.decks) {
      world.createCollider(
        ColliderDesc.cuboid((deck.maxX - deck.minX) / 2, 0.1, (deck.maxZ - deck.minZ) / 2)
          .setTranslation(
            (deck.minX + deck.maxX) / 2,
            deck.height - 0.1,
            (deck.minZ + deck.maxZ) / 2,
          )
          .setCollisionGroups(ROAD),
      );
    }

    for (const ramp of city.ramps) {
      const geometry = makeRampGeometry(ramp);
      const vertices = new Float32Array(geometry.getAttribute("position").array);
      const index = geometry.getIndex();

      if (!index) {
        throw new Error("Ramp physics needs indexed triangles");
      }

      const rotation = { x: 0, y: Math.sin(ramp.yaw / 2), z: 0, w: Math.cos(ramp.yaw / 2) };
      const surfaceCount = geometry.groups[0].count;
      const indices = new Uint32Array(index.array);

      const addMesh = (points: Float32Array, triangles: Uint32Array, groups: number) => {
        world.createCollider(
          ColliderDesc.trimesh(points, triangles)
            .setTranslation(ramp.x, 0, ramp.z)
            .setRotation(rotation)
            .setCollisionGroups(groups)
            .setFriction(0),
        );
      };

      // The top and both vertical sides have the same ribbon topology. Keep
      // the riding surface ray-only so the front bumper clears steep kickers.
      addMesh(vertices, indices.slice(0, surfaceCount), ROAD);
      addMesh(vertices, indices.slice(surfaceCount, 3 * surfaceCount), SOLID);
      geometry.dispose();

      if (ramp.kind === "grade") {
        for (const side of [-1, 1]) {
          const barrier = makeRampRibbonGeometry(
            ramp,
            side * (ramp.width / 2 - RAMP_BARRIER_WIDTH / 2),
            RAMP_BARRIER_WIDTH,
            0,
            1,
            true,
          );

          const faces = barrier.getIndex();

          if (faces) {
            addMesh(
              new Float32Array(barrier.getAttribute("position").array),
              new Uint32Array(faces.array),
              SOLID,
            );
          }

          barrier.dispose();
        }
      } else {
        // The chassis extends ahead of the wheel origin at the launch lip.
        const half = rampHeight(ramp, 1 - SOLID_MARGIN / ramp.length) / 2;
        world.createCollider(
          ColliderDesc.cuboid(ramp.width / 2, half, 0.05)
            .setTranslation(
              ramp.x + (Math.sin(ramp.yaw) * ramp.length) / 2,
              half,
              ramp.z + (Math.cos(ramp.yaw) * ramp.length) / 2,
            )
            .setRotation(rotation)
            .setCollisionGroups(SOLID),
        );
      }
    }

    // Pavement supports loose objects. The cab samples the detailed curb
    // profile per wheel, including the lowered pedestrian crossings.
    for (let i = 0; i < GRID_SIZE; i++) {
      for (let j = 0; j < GRID_SIZE; j++) {
        const x = blockCenter(i);
        const z = blockCenter(j);

        if (!zoneAt(x, z)) {
          world.createCollider(
            ColliderDesc.cuboid(INNER_EDGE + 2.1, WALK_HEIGHT / 2, INNER_EDGE + 2.1)
              .setTranslation(x, WALK_HEIGHT / 2, z)
              .setCollisionGroups(0x00010008),
          );
        }
      }
    }

    for (const box of city.buildingAABBs) {
      world.createCollider(
        ColliderDesc.cuboid(
          (box.maxX - box.minX) / 2,
          (box.top - box.base) / 2,
          (box.maxZ - box.minZ) / 2,
        )
          .setTranslation(
            (box.minX + box.maxX) / 2,
            (box.top + box.base) / 2,
            (box.minZ + box.maxZ) / 2,
          )
          .setFriction(0)
          .setCollisionGroups(SOLID),
      );
    }

    for (const side of [-1, 1]) {
      const center = side * (CAR_BOUNDARY + SOLID_MARGIN + 1);
      world.createCollider(
        ColliderDesc.cuboid(1, WORLD_HALF, WORLD_HALF)
          .setTranslation(center, 0, 0)
          .setFriction(0)
          .setCollisionGroups(SOLID),
      );
      world.createCollider(
        ColliderDesc.cuboid(WORLD_HALF, WORLD_HALF, 1)
          .setTranslation(0, 0, center)
          .setFriction(0)
          .setCollisionGroups(SOLID),
      );
    }

    // Populate the query pipeline for the first wheel cast.
    world.step();
    this.reset();
  }

  groundHeight(x: number, z: number, height: number, stepUp = STEP_UP) {
    const origin = this.ray.origin;
    origin.x = x;
    origin.y = height + stepUp + 0.001;
    origin.z = z;

    const hit = this.world.castRayAndGetNormal(
      this.ray,
      origin.y + 0.01,
      false,
      undefined,
      WHEELS_QUERY,
    );

    const top = hit && hit.normal.y > 0 ? origin.y - hit.timeOfImpact : 0;

    return top > 0.0001 ? top : 0;
  }

  reset() {
    this.lastHeight = undefined;
    this.rebound = 0;
    this.steering = 0;
    this.cab.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.heave = 0;
  }

  private escape(pose: Pose, height: number, dt: number) {
    for (let radius = 0.5; radius <= 9; radius += 0.5) {
      for (let i = 0; i < 8; i++) {
        const dx = Math.cos((i * Math.PI) / 4);
        const dz = Math.sin((i * Math.PI) / 4);

        if (!blocked(this.city, pose.x + dx * radius, pose.z + dz * radius, height)) {
          const step = Math.min(radius, 14 * dt);
          pose.x += dx * step;
          pose.z += dz * step;

          return;
        }
      }
    }
  }

  boost(speed: PlanarVelocity, x: number, z: number, amount: number) {
    const { cab, velocity, impulse } = this;
    velocity.x = speed.x;
    velocity.z = speed.y;
    cab.setLinvel(velocity, true);
    impulse.x = x * amount;
    impulse.y = 0;
    impulse.z = z * amount;
    cab.applyImpulse(impulse, true);
    cab.linvel(velocity);
    speed.x = velocity.x;
    speed.y = velocity.z;
  }

  turnOnImpact(torque: number) {
    this.impulse.x = 0;
    this.impulse.y = torque;
    this.impulse.z = 0;
    this.cab.applyTorqueImpulse(this.impulse, true);
  }

  compress(speed: number) {
    this.rebound -= speed;
  }

  dispose() {
    this.world.free();
  }

  step(
    pose: Pose,
    speed: PlanarVelocity,
    height: number,
    vertical: number,
    flying: boolean,
    dt: number,
    impact: Impact,
    input: WheelInput,
  ) {
    const { world, cab, vehicle, position, velocity, rotation } = this;
    position.x = pose.x;
    position.y = height + CAR_ORIGIN_HEIGHT + (flying ? 0 : this.heave);
    position.z = pose.z;
    velocity.x = speed.x;

    // Preserve uphill velocity so suspension damping does not repeatedly
    // brake against the same slope as the surface anchor rises.
    const climb =
      this.lastHeight === undefined || dt <= 0
        ? 0
        : Math.min(20, Math.max(0, (height - this.lastHeight) / dt));

    velocity.y = flying ? vertical : climb + this.rebound;
    this.rebound = 0;
    this.lastHeight = height;
    velocity.z = speed.y;
    rotation.y = Math.sin(pose.yaw / 2);
    rotation.w = Math.cos(pose.yaw / 2);
    cab.setTranslation(position, true);
    cab.setRotation(rotation, true);
    cab.setLinvel(velocity, true);

    if (flying) {
      this.reset();
    }

    const steps = Math.max(1, Math.ceil(dt * 120));

    if (dt <= 0) {
      position.y = height;

      return this.motion;
    }

    const { tuning } = useLab.getState();
    world.gravity.y = -tuning.gravity;
    cab.collider(0).setRestitution(tuning.bounce);
    const grip = tuning.grip * (1 - 0.45 * atmosphere.wet);
    this.traffic.prepare(world, pose.x, pose.z, height, flying, dt);
    const h = dt / steps;

    if (!flying) {
      for (let wheel = 0; wheel < WHEELS.length; wheel++) {
        const front = wheel < 2;
        vehicle.setWheelSteering(wheel, front ? input.steer : 0);
        vehicle.setWheelSuspensionStiffness(
          wheel,
          (tuning.gravity * tuning.suspension) / (4 * SAG),
        );
        vehicle.setWheelEngineForce(wheel, (input.engine * tuning.power) / 4);
        vehicle.setWheelBrake(wheel, (input.brake * h) / 4);
        vehicle.setWheelSideFrictionStiffness(
          wheel,
          grip * (input.handbrake && !front ? 0.015 : 0.18),
        );
      }
    }

    for (let i = 0; i < steps; i++) {
      if (!flying) {
        vehicle.updateVehicle(h, undefined, WHEELS_QUERY);
      }

      cab.linvel(velocity);
      const vx = velocity.x;
      const vz = velocity.z;
      world.timestep = h;
      world.step();
      cab.translation(position);
      cab.linvel(velocity);
      cab.rotation(rotation);
      const angle = 2 * Math.atan2(rotation.y, rotation.w);
      pose.yaw = angle + Math.round((pose.yaw - angle) / (2 * Math.PI)) * 2 * Math.PI;
      pose.x = position.x;
      pose.z = position.z;
      this.traffic.report(world, cab, vx, vz, velocity.x - vx, velocity.z - vz, impact);
    }

    this.traffic.finish();
    speed.x = velocity.x;
    speed.y = velocity.z;

    if (!flying) {
      this.heave = Math.max(
        -0.105,
        Math.min(0.075, position.y - height - CAR_ORIGIN_HEIGHT - climb * dt),
      );
      this.rebound += Math.max(-3, Math.min(3, velocity.y - climb));
      this.steering = vehicle.wheelSteering(0) ?? 0;

      for (let wheel = 0; wheel < WHEELS.length; wheel++) {
        this.wheelAngles[wheel] = vehicle.wheelRotation(wheel) ?? 0;
      }
    }

    // A deep overlap on landing can resolve vertically. The grounded controller
    // snaps back to road height, so also guide a trapped cab toward a clear side.
    if (!flying && Math.hypot(speed.x, speed.y) < 1 && blocked(this.city, pose.x, pose.z, height)) {
      this.escape(pose, height, dt);
    }

    position.y -= CAR_ORIGIN_HEIGHT;

    return this.motion;
  }
}
