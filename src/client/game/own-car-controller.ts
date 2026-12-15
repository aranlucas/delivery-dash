import { BOOST_MAX_SPEED, CAR_ORIGIN_HEIGHT as RIDE_HEIGHT } from "../../shared/vehicle";
import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { TICK_HZ, type Phase } from "../../shared/protocol";
import { blocked, groundHeightAt, safeTravel, type City, type Ramp } from "../../shared/city";
import { crossesLanding, rampSurface } from "../../shared/ramps";
import { crossesBoostPad } from "../../shared/boost-pads";
import { send } from "../net";
import { remotePositions, useGameStore } from "../store";
import {
  MAX_TRAFFIC_SWEEP,
  NEAR_MISS_EXIT_RADIUS,
  TRAFFIC_CONTACT_RADIUS,
  addDriftCharge,
  rushRewardForCharge,
  rushRewardForTier,
  rushTierForCharge,
  updateNearMissPass,
  type NearMissTracker,
  type RushTier,
} from "./arcade-rewards";
import {
  type CarPose,
  RECOVERY_SECONDS,
  advanceDrivingTimers,
  resetTelemetry,
  drivingRequests,
  drivingTelemetry,
  ownPose,
  requestCarRecovery,
  wheelDrive,
  cabVelocity,
  reportImpact,
} from "./driving-state";
import { findCarRecovery, type RecoveryPose } from "./car-recovery";
import { wheelSupport, WALK_HEIGHT } from "./city/sidewalk";
import { resolveHit, trafficContact, type Velocity } from "./impacts";
import { trafficCars, trafficMotion } from "./traffic";
import {
  countTricks,
  createAirTricks,
  landAirTricks,
  stepAirTricks,
  trickLabel,
  trickScore,
  type AirTricks,
} from "./air-tricks";
import { MAX_DRAFT, inSlipstream, pulledOutOfSlipstream, slingshotFor } from "./slipstream";

const FORWARD_ACCELERATION = 31;

const REVERSE_ACCELERATION = 18;

const BRAKE_DECELERATION = 48;

const COAST_DECELERATION = 5.5;

const HANDBRAKE_DECELERATION = 8;

const NORMAL_MAX_SPEED = 38;

const REVERSE_MAX_SPEED = 16;

const BOOST_DRAIN_PER_SECOND = 27;

const BOOST_RECHARGE_PER_SECOND = 12;

const GRAVITY = 46;

/** Cap on the climb rate a slope can convert into a launch, so ledges never fire the car skyward. */
const MAX_LAUNCH_SPEED = 20;

/** A rise bigger than this in one frame is a ledge to step onto, not a slope to ride off. */
const LEDGE_SNAP = 1.4;

const AIR_STEER_RATE = 1.5;

/** Hydraulic hop: about 1.5 m of lift, enough to clear a parked car or a traffic roof. */
const HOP_SPEED = 12;

/** Hopping while a ramp is already throwing the car up adds less, but on top of the launch. */
const OLLIE_BONUS = 9;

const HOP_COOLDOWN = 0.45;

/** A hop pressed just before the wheels touch still fires, so landings can chain into hops. */
const HOP_BUFFER = 0.18;

/** Wheels this far up clear a traffic car's roof instead of hitting it. */
const LEAPFROG_HEIGHT = 1.1;

const SLIPSTREAM_RECHARGE = 22;

const TAU = Math.PI * 2;

const wrapAngle = (angle: number) => angle - TAU * Math.round(angle / TAU);

const BOOST_PAD_IMPULSE = 13;

/** Ceiling a pad can shove the car to. Without it, chained pads out-run the speed limiter's decay. */
const BOOST_PAD_MAX_SPEED = 64;

const RUSH_ACCELERATION = 18;

const pressed = new Set<string>();

const CONTROL_KEYS = new Set([
  "w",
  "a",
  "s",
  "d",
  "arrowup",
  "arrowleft",
  "arrowdown",
  "arrowright",
  " ",
  "shift",
  "r",
  "e",
]);

const approachZero = (value: number, amount: number) =>
  value > 0 ? Math.max(0, value - amount) : Math.min(0, value + amount);

const driftCallout = (score: number) => {
  if (score >= 600) {
    return "CRAZY DRIFT!";
  }

  if (score >= 300) {
    return "WILD DRIFT!";
  }

  if (score >= 120) {
    return "NICE DRIFT!";
  }

  return "DRIFT!";
};

/**
 * Nudge a car out of geometry it can only have reached by landing on it — a jump that ends inside
 * a guardrail or a bridge column would otherwise wedge it there forever.
 */
interface HorizontalPosition {
  x: number;
  z: number;
}

interface RushState {
  remaining: number;
  maxSpeed: number;
  tier: RushTier;
}

function unstick(city: City, pose: HorizontalPosition, height: number, step: number) {
  for (const radius of [2.5, 5, 9]) {
    for (let a = 0; a < 8; a++) {
      const angle = (a / 8) * Math.PI * 2;

      const dx = Math.cos(angle);
      const dz = Math.sin(angle);

      if (blocked(city, pose.x + dx * radius, pose.z + dz * radius, height)) {
        continue;
      }

      const distance = Math.min(radius, step);
      pose.x += dx * distance;
      pose.z += dz * distance;

      return true;
    }
  }

  return false;
}

function rampUnder(city: City, x: number, z: number, ground: number): Ramp | undefined {
  for (const ramp of city.ramps) {
    const rampGround = rampSurface(ramp, x, z);

    if (rampGround !== undefined && Math.abs(rampGround - ground) < 1e-4) {
      return ramp;
    }
  }

  return undefined;
}

type DraftLeader = { kind: "traffic"; index: number } | { kind: "rival"; id: string };

function leaderPose(leader: DraftLeader) {
  return leader.kind === "traffic" ? trafficCars[leader.index] : remotePositions.get(leader.id);
}

/** Street traffic only drives at ground level; rivals count at any height they share with us. */
function findDraftLeader(
  own: CarPose,
  onStreet: boolean,
  selfId: string | undefined,
): DraftLeader | undefined {
  if (onStreet) {
    for (let index = 0; index < trafficCars.length; index++) {
      if (inSlipstream(own, trafficCars[index])) {
        return { kind: "traffic", index };
      }
    }
  }

  for (const [id, pose] of remotePositions) {
    if (id !== selfId && Math.abs(pose.y - own.y) < 1.5 && inSlipstream(own, pose)) {
      return { kind: "rival", id };
    }
  }

  return undefined;
}

/** Counts each traffic car once per flight, however many frames the car spends above it. */
function leapfrogOver(cleared: Set<number>, index: number, distance: number) {
  if (distance >= TRAFFIC_CONTACT_RADIUS || cleared.has(index)) {
    return false;
  }

  cleared.add(index);

  return true;
}

const airCallout = (seconds: number) => {
  if (seconds >= 1.7) {
    return "INSANE AIR!";
  }

  if (seconds >= 1.1) {
    return "HUGE AIR!";
  }

  return "BIG AIR!";
};

export type OwnCarProps = {
  spawn: [number, number];
  spawnYaw?: number;
  city: City;
  phase: Phase;
  color: string;
  carrying: boolean;
  controlsEnabled?: boolean;
};

function createDrivingVectors() {
  return {
    handling: { steering: 0, spin: 0, pitch: 0, roll: 0, skid: 0 },
    curb: new THREE.Vector3(),
    velocity: new THREE.Vector2(),
    forwardVector: new THREE.Vector2(),
    rightVector: new THREE.Vector2(),
  };
}

export function useOwnCarController({
  spawn,
  spawnYaw = 0,
  city,
  phase,
  controlsEnabled = true,
}: OwnCarProps) {
  const group = useRef<THREE.Group>(null);
  const visual = useRef<THREE.Group>(null);
  const vectors = useRef<ReturnType<typeof createDrivingVectors> | null>(null);

  useLayoutEffect(() => {
    vectors.current = createDrivingVectors();
  }, []);

  const driftGrace = useRef(0);
  const driftHold = useRef(0);
  const rewardCalloutHold = useRef(0);
  const driftCharge = useRef(0);
  const previousHandbrake = useRef(false);

  const rush = useRef<RushState>({
    remaining: 0,
    maxSpeed: NORMAL_MAX_SPEED,
    tier: 0,
  });

  const nearMisses = useRef(new Map<number, NearMissTracker>());
  const sent = useRef(0);
  /** Height of the ground the wheels are on (or falling toward); ownPose.y adds the ride height. */
  const surface = useRef(0);
  const vertical = useRef(0);
  const suspensionSpeed = useRef(0);
  const airborne = useRef(false);
  const padCooldown = useRef(0);
  const pitch = useRef(0);
  const tricks = useRef<AirTricks>(createAirTricks());
  const hopBuffer = useRef(0);
  const hopCooldown = useRef(0);
  const leapfrogged = useRef(new Set<number>());
  /** Keys pressed since takeoff; only these can start a trick. */
  const airKeys = useRef(new Set<string>());
  const draftLeader = useRef<DraftLeader | undefined>(undefined);
  const seenRecovery = useRef(drivingRequests.recovery);
  const driving = controlsEnabled && (phase === "racing" || phase === "lobby");
  const spawnX = spawn[0];
  const spawnZ = spawn[1];

  const reset = useCallback(
    (destination?: RecoveryPose, refillBoost = true) => {
      const boost = drivingTelemetry.boost;
      ownPose.x = destination?.x ?? spawnX;
      ownPose.z = destination?.z ?? spawnZ;
      ownPose.y = RIDE_HEIGHT;
      ownPose.yaw = destination?.yaw ?? spawnYaw;
      ownPose.speed = 0;
      wheelDrive.speed = 0;
      wheelDrive.heave = 0;
      suspensionSpeed.current = 0;
      sent.current = 0;
      vectors.current?.velocity.set(0, 0);

      if (vectors.current) {
        Object.assign(vectors.current.handling, {
          steering: 0,
          spin: 0,
          pitch: 0,
          roll: 0,
          skid: 0,
        });
      }

      driftGrace.current = 0;
      driftHold.current = 0;
      rewardCalloutHold.current = 0;
      driftCharge.current = 0;
      previousHandbrake.current = false;
      rush.current = { remaining: 0, maxSpeed: NORMAL_MAX_SPEED, tier: 0 };
      nearMisses.current.clear();
      surface.current = 0;
      vectors.current?.curb.set(0, 0, 0);
      vertical.current = 0;
      airborne.current = false;
      padCooldown.current = 0;
      tricks.current = createAirTricks();
      hopBuffer.current = 0;
      hopCooldown.current = 0;
      leapfrogged.current.clear();
      draftLeader.current = undefined;
      resetTelemetry();

      if (!refillBoost) {
        drivingTelemetry.boost = boost;
      }

      drivingTelemetry.recoverySequence++;
    },
    [spawnX, spawnZ, spawnYaw],
  );

  useEffect(() => {
    if (!controlsEnabled) {
      pressed.clear();

      // oxlint-disable-next-line unicorn/no-useless-undefined
      return undefined;
    }

    const keyDown = (event: KeyboardEvent) => {
      const target = event.target;

      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }

      const key = event.key.toLowerCase();

      if (!CONTROL_KEYS.has(key)) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      event.preventDefault();

      if (key === "r") {
        if (!event.repeat) {
          requestCarRecovery();
        }

        return;
      }

      if (key === "e") {
        if (!event.repeat) {
          hopBuffer.current = HOP_BUFFER;
        }

        return;
      }

      pressed.add(key);

      if (airborne.current && !event.repeat) {
        airKeys.current.add(key);
      }
    };

    const keyUp = (event: KeyboardEvent) => pressed.delete(event.key.toLowerCase());

    const clearKeys = () => {
      pressed.clear();
      previousHandbrake.current = false;
      driftCharge.current = 0;
      rush.current.remaining = 0;
      rush.current.tier = 0;
      drivingTelemetry.rushTier = 0;
    };

    const clearHiddenKeys = () => {
      if (document.hidden) {
        clearKeys();
      }
    };

    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", clearHiddenKeys);

    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", clearKeys);
      document.removeEventListener("visibilitychange", clearHiddenKeys);
      clearKeys();
    };
  }, [controlsEnabled]);
  useEffect(() => {
    reset();
  }, [reset]);
  useEffect(() => {
    if (phase === "countdown") {
      reset();
      send({ t: "pos", ...ownPose });
    }
  }, [phase, reset]);
  useFrame((state, dt) => {
    if (!vectors.current) {
      return;
    }

    const { velocity, forwardVector, rightVector, curb, handling } = vectors.current;
    const d = advanceDrivingTimers(dt);
    rewardCalloutHold.current = Math.max(0, rewardCalloutHold.current - d);
    rush.current.remaining = Math.max(0, rush.current.remaining - d);

    if (rush.current.remaining === 0) {
      rush.current.tier = 0;
    }

    if (seenRecovery.current !== drivingRequests.recovery) {
      seenRecovery.current = drivingRequests.recovery;

      if (driving && drivingTelemetry.recoverySeconds === 0) {
        reset(
          findCarRecovery(city, ownPose, { x: spawnX, z: spawnZ, yaw: spawnYaw }, trafficCars),
          false,
        );
        drivingTelemetry.recoverySeconds = RECOVERY_SECONDS;
      }
    }

    if (driving) {
      if (drivingRequests.propDrag > 0) {
        velocity.multiplyScalar(1 - drivingRequests.propDrag);
        suspensionSpeed.current -= drivingRequests.propDrag * 8;
        drivingRequests.propDrag = 0;
      }

      const previousX = ownPose.x;
      const previousZ = ownPose.z;

      const throttle =
        pressed.has("w") || pressed.has("arrowup")
          ? 1
          : pressed.has("s") || pressed.has("arrowdown")
            ? -1
            : 0;

      const steer =
        pressed.has("a") || pressed.has("arrowleft")
          ? 1
          : pressed.has("d") || pressed.has("arrowright")
            ? -1
            : 0;

      const handbrake = pressed.has(" ") || pressed.has("space");
      const boostHeld = pressed.has("shift");
      const flying = airborne.current;
      const forward = forwardVector.set(Math.sin(ownPose.yaw), Math.cos(ownPose.yaw));
      let longitudinal = velocity.dot(forward);
      const speedBeforeSteer = velocity.length();
      drivingTelemetry.braking = !flying && (handbrake || throttle * longitudinal < -0.5);

      if (flying) {
        // Mid-air the wheels have nothing to bite. Plain steering aims the landing. Tricks need
        // keys pressed during this flight, so a held throttle or a drift carried off a lip never
        // starts one: Space + steer spins, Space + a fresh up/down flips, Shift + steer rolls.
        const fresh = (...keys: string[]) =>
          keys.some((key) => pressed.has(key) && airKeys.current.has(key));

        const spinning = fresh(" ");
        const rolling = !spinning && fresh("shift");
        const flip = fresh("w", "arrowup") ? 1 : fresh("s", "arrowdown") ? -1 : 0;

        ownPose.yaw += stepAirTricks(
          tricks.current,
          {
            spin: spinning ? steer : 0,
            flip: spinning ? flip : 0,
            roll: rolling ? steer : 0,
          },
          d,
        );

        if (!spinning && !rolling) {
          ownPose.yaw += steer * AIR_STEER_RATE * d;
        }
      } else {
        handling.steering = THREE.MathUtils.damp(
          handling.steering,
          steer,
          steer === 0 ? 17 : 12,
          d,
        );
        const steeringAuthority = THREE.MathUtils.clamp(speedBeforeSteer / 3, 0, 1);

        const steeringRate = THREE.MathUtils.lerp(
          0.85,
          handbrake ? 2.8 : 2.15,
          THREE.MathUtils.clamp(speedBeforeSteer / 28, 0, 1),
        );

        const motionDirection = Math.sign(longitudinal || throttle);
        const highSpeed = THREE.MathUtils.smoothstep(speedBeforeSteer, 30, 55);
        ownPose.yaw +=
          handling.steering *
          steeringRate *
          steeringAuthority *
          motionDirection *
          d *
          (handbrake ? 1 : 1 - 0.28 * highSpeed);
      }

      const decay = Math.exp(-6 * d);
      ownPose.yaw += (handling.spin * (1 - decay)) / 6;
      handling.spin *= decay;
      handling.skid = Math.max(0, handling.skid - d);
      handling.pitch *= decay;
      handling.roll *= decay;
      forward.set(Math.sin(ownPose.yaw), Math.cos(ownPose.yaw));
      const right = rightVector.set(Math.cos(ownPose.yaw), -Math.sin(ownPose.yaw));
      longitudinal = velocity.dot(forward);
      let lateral = velocity.dot(right);

      const boosting =
        !flying && boostHeld && throttle > 0 && longitudinal > -1 && drivingTelemetry.boost > 0;

      const rushing = !flying && rush.current.remaining > 0;

      const maxForward = Math.max(
        NORMAL_MAX_SPEED,
        boosting ? BOOST_MAX_SPEED : 0,
        rushing ? rush.current.maxSpeed : 0,
      );

      if (flying) {
        longitudinal *= Math.exp(-0.15 * d);
      } else if (throttle > 0) {
        // Above the cap the throttle stops pushing, or it would out-accelerate the limiter's bleed.
        longitudinal +=
          (longitudinal < 0
            ? BRAKE_DECELERATION
            : longitudinal > maxForward
              ? 0
              : FORWARD_ACCELERATION + (boosting ? 24 : 0) + (rushing ? RUSH_ACCELERATION : 0)) * d;
      } else if (throttle < 0) {
        longitudinal -= (longitudinal > 0 ? BRAKE_DECELERATION : REVERSE_ACCELERATION) * d;
      } else {
        longitudinal = approachZero(longitudinal, COAST_DECELERATION * d);
      }

      if (handbrake && !flying) {
        longitudinal = approachZero(longitudinal, HANDBRAKE_DECELERATION * d);
      }

      if (longitudinal >= 0) {
        longitudinal =
          longitudinal > maxForward
            ? Math.max(maxForward, longitudinal - 9 * d)
            : Math.min(maxForward, longitudinal);
      } else {
        longitudinal = Math.max(-REVERSE_MAX_SPEED, longitudinal);
      }

      // Keep a world-space lateral component. Low grip on the handbrake lets
      // the car rotate underneath its momentum instead of snapping to forward.
      lateral *= Math.exp(-(flying ? 0.12 : handbrake ? 0.65 : 3.8) * d);
      velocity.copy(forward).multiplyScalar(longitudinal).addScaledVector(right, lateral);

      const speedLimit = longitudinal < 0 ? REVERSE_MAX_SPEED : maxForward;
      const totalSpeed = velocity.length();

      if (totalSpeed > speedLimit) {
        const easedLimit =
          boosting || rushing ? speedLimit : Math.max(speedLimit, totalSpeed - 9 * d);

        velocity.setLength(easedLimit);
      }

      if (boosting) {
        drivingTelemetry.boost = Math.max(0, drivingTelemetry.boost - BOOST_DRAIN_PER_SECOND * d);
      } else {
        drivingTelemetry.boost = Math.min(
          100,
          drivingTelemetry.boost + BOOST_RECHARGE_PER_SECOND * d,
        );
      }

      const collide = (nx: number, nz: number, other?: Velocity) => {
        cabVelocity.vx = velocity.x;
        cabVelocity.vz = velocity.y;
        const speed = resolveHit(cabVelocity, nx, nz, other);
        velocity.set(cabVelocity.vx, cabVelocity.vz);

        if (speed < 2) {
          return 0;
        }

        const side = nx * right.x + nz * right.y;
        const nose = nx * forward.x + nz * forward.y;
        const force = Math.min(1, speed / 30);
        handling.spin = THREE.MathUtils.clamp(handling.spin - side * nose * force * 4, -2.6, 2.6);
        handling.roll = side * force * 0.22;
        handling.pitch = -nose * force * 0.18;
        suspensionSpeed.current = -force * 1.6;
        const reach = other ? 1.45 : 1.12;
        reportImpact(
          ownPose.x - nx * reach,
          ownPose.y - 0.16,
          ownPose.z - nz * reach,
          nx,
          nz,
          speed,
        );

        if (speed > 5) {
          handling.skid = 0.38;

          if (rewardCalloutHold.current === 0) {
            drivingTelemetry.callout = "";
            drivingTelemetry.calloutScore = 0;
          }

          rush.current.remaining = 0;
          rush.current.tier = 0;
          driftCharge.current = 0;
          drivingTelemetry.draft = 0;
          draftLeader.current = undefined;
        }

        return force;
      };

      const travelX = safeTravel(
        city,
        ownPose.x,
        ownPose.z,
        velocity.x * d,
        0,
        surface.current,
        !airborne.current,
      );

      ownPose.x += velocity.x * d * travelX;

      if (travelX < 1) {
        collide(-Math.sign(velocity.x), 0);
      }

      const travelZ = safeTravel(
        city,
        ownPose.x,
        ownPose.z,
        0,
        velocity.y * d,
        surface.current,
        !airborne.current,
      );

      ownPose.z += velocity.y * d * travelZ;

      if (travelZ < 1) {
        collide(0, -Math.sign(velocity.y));
      }

      if (
        blocked(city, ownPose.x, ownPose.z, surface.current) &&
        unstick(city, ownPose, surface.current, 14 * d)
      ) {
        velocity.multiplyScalar(0.4);
      }

      // A close traffic pass pays only after the player exits cleanly. Contact
      // still shoves the taxi and invalidates that pass.
      let nearMissAwards = 0;
      let leapfrogs = 0;

      if (surface.current < 2) {
        const overhead = airborne.current && surface.current > LEAPFROG_HEIGHT;

        for (let index = 0; index < trafficCars.length; index++) {
          const car = trafficCars[index];

          const dx = ownPose.x - car.x;
          const dz = ownPose.z - car.z;

          const distance = Math.hypot(dx, dz);

          // A hop that carries the wheels over a roof is a leapfrog, not a collision.
          if (overhead) {
            nearMisses.current.delete(index);
            leapfrogs += Number(leapfrogOver(leapfrogged.current, index, distance));

            continue;
          }

          const existingPass = nearMisses.current.get(index);

          // A distant car cannot reach the reward zone in one valid sweep.
          // Avoid allocating tracker results for most of the city traffic.
          if (!existingPass && distance > NEAR_MISS_EXIT_RADIUS + MAX_TRAFFIC_SWEEP) {
            continue;
          }

          const trafficPass = updateNearMissPass(existingPass, dx, dz, velocity.length());

          if (!trafficPass.tracker.pass && distance > NEAR_MISS_EXIT_RADIUS + MAX_TRAFFIC_SWEEP) {
            nearMisses.current.delete(index);
          } else {
            nearMisses.current.set(index, trafficPass.tracker);
          }

          if (trafficPass.awarded) {
            nearMissAwards++;
          }

          if (!trafficPass.contacted) {
            continue;
          }

          const motion = trafficMotion[index];

          const { nx, nz } = trafficContact(
            existingPass,
            dx,
            dz,
            velocity.x - motion.vx,
            velocity.y - motion.vz,
          );

          const force = collide(nx, nz, motion);

          if (force > 0) {
            const side = nx * Math.cos(car.yaw) - nz * Math.sin(car.yaw);
            motion.spin = THREE.MathUtils.clamp(motion.spin - side * force * 4, -5, 5);
          }

          // Resolve on the entry side even when a fast sweep crossed the center.
          const push = Math.max(0, TRAFFIC_CONTACT_RADIUS - dx * nx - dz * nz);
          const pushX = nx * push;
          const pushZ = nz * push;

          ownPose.x +=
            pushX *
            safeTravel(city, ownPose.x, ownPose.z, pushX, 0, surface.current, !airborne.current);
          ownPose.z +=
            pushZ *
            safeTravel(city, ownPose.x, ownPose.z, 0, pushZ, surface.current, !airborne.current);
        }
      } else {
        nearMisses.current.clear();
      }

      // Slipstream: tuck in behind a traffic car or a rival to refill boost, then swerve out of
      // the wake for a slingshot. Braking away or dropping back forfeits the draft.
      const leader = airborne.current
        ? undefined
        : findDraftLeader(
            { ...ownPose, speed: velocity.length() },
            surface.current < 2,
            useGameStore.getState().selfId,
          );

      if (leader) {
        draftLeader.current = leader;
        drivingTelemetry.draft = Math.min(MAX_DRAFT, drivingTelemetry.draft + d);
        drivingTelemetry.boost = Math.min(100, drivingTelemetry.boost + SLIPSTREAM_RECHARGE * d);
      } else if (draftLeader.current) {
        const previousLeader = leaderPose(draftLeader.current);
        const slingshot = slingshotFor(drivingTelemetry.draft);
        draftLeader.current = undefined;

        if (
          slingshot &&
          previousLeader &&
          throttle > 0 &&
          !airborne.current &&
          pulledOutOfSlipstream(ownPose, previousLeader)
        ) {
          const heading = forward.set(Math.sin(ownPose.yaw), Math.cos(ownPose.yaw));
          const along = velocity.dot(heading);
          velocity.addScaledVector(
            heading,
            Math.max(0, Math.min(slingshot.impulse, slingshot.maxSpeed - along)),
          );
          rush.current = {
            remaining: slingshot.duration,
            maxSpeed: slingshot.maxSpeed,
            tier: rush.current.tier || 1,
          };
          drivingTelemetry.driftScore += slingshot.score;
          drivingTelemetry.callout = "SLINGSHOT!";
          drivingTelemetry.calloutScore = slingshot.score;
          drivingTelemetry.rewardTier = 2;
          drivingTelemetry.rewardSequence++;
          rewardCalloutHold.current = 0.75;
          driftGrace.current = Math.max(driftGrace.current, 0.9);
          driftHold.current = 1;
        }

        drivingTelemetry.draft = 0;
      }

      // Boost strips: full tank plus a shove, so a pad into a ramp is the big jump.
      padCooldown.current = Math.max(0, padCooldown.current - d);

      if (!airborne.current && padCooldown.current === 0) {
        for (let index = 0; index < city.boostPads.length; index++) {
          const pad = city.boostPads[index];

          if (
            !crossesBoostPad(
              pad,
              previousX,
              previousZ,
              ownPose.x,
              ownPose.z,
              surface.current,
              velocity.length(),
            )
          ) {
            continue;
          }

          padCooldown.current = 0.6;
          drivingTelemetry.padPulse = 0.9;
          drivingTelemetry.boostPadIndex = index;
          drivingTelemetry.boost = 100;
          drivingTelemetry.callout = "TURBO!";
          drivingTelemetry.calloutScore = 90;
          drivingTelemetry.driftScore += 90;
          drivingTelemetry.rewardTier = 1;
          drivingTelemetry.rewardSequence++;
          rewardCalloutHold.current = 0.55;
          driftGrace.current = 0.5;

          const sin = Math.sin(pad.yaw);
          const cos = Math.cos(pad.yaw);

          const along = velocity.x * sin + velocity.y * cos;
          const impulse = Math.max(0, Math.min(BOOST_PAD_IMPULSE, BOOST_PAD_MAX_SPEED - along));
          velocity.setX(velocity.x + sin * impulse);
          velocity.setY(velocity.y + cos * impulse);

          if (velocity.length() > BOOST_PAD_MAX_SPEED) {
            velocity.setLength(BOOST_PAD_MAX_SPEED);
          }

          break;
        }
      }

      // Vertical pass: ride the surface, launch off a lip, fall off an edge, land.
      const structure = groundHeightAt(
        city,
        ownPose.x,
        ownPose.z,
        surface.current,
        airborne.current ? 0 : undefined,
      );

      const support = wheelSupport(ownPose.x, ownPose.z, ownPose.yaw, curb);
      const ground = Math.max(structure, support.y);
      const onPavement = support.y > structure;

      if (!onPavement || airborne.current) {
        support.set(0, 0, 0);
      }

      const wasAirborne = airborne.current;
      let launchRamp: Ramp | undefined;

      if (airborne.current) {
        const previousHeight = surface.current;
        vertical.current -= GRAVITY * d;
        surface.current += vertical.current * d;
        drivingTelemetry.airTime += d;

        if (crossesLanding(previousHeight, surface.current, ground, vertical.current)) {
          const drop = -vertical.current;
          reportImpact(ownPose.x, ground, ownPose.z, 0, 0, drop, true);
          suspensionSpeed.current = -Math.min(2.8, drop * 0.15);
          surface.current = ground;
          airborne.current = false;
          vertical.current = 0;
          drivingTelemetry.impactPulse = Math.max(
            drivingTelemetry.impactPulse,
            THREE.MathUtils.clamp(drop / 30, 0.12, 1),
          );

          const travelSpeed = velocity.length();

          const landing = landAirTricks(
            tricks.current,
            ownPose.yaw,
            travelSpeed > 6 ? Math.atan2(velocity.x, velocity.y) : undefined,
          );

          tricks.current = createAirTricks();

          if (landing.kind === "wipeout") {
            // Touching down mid-rotation scrubs the speed, the combo, and any burst in progress.
            velocity.multiplyScalar(0.3);
            rush.current.remaining = 0;
            rush.current.tier = 0;
            driftCharge.current = 0;
            drivingTelemetry.impactPulse = 1;
            drivingTelemetry.driftScore = 0;
            drivingTelemetry.combo = 0;
            drivingTelemetry.callout = "WIPEOUT!";
            drivingTelemetry.calloutScore = 0;
            rewardCalloutHold.current = 1.1;
            driftGrace.current = 0;
            driftHold.current = 0;
          } else if (landing.kind === "clean") {
            // Stick the landing: square the car to its momentum and pay a burst per trick.
            ownPose.yaw += landing.spinCorrection;
            velocity.set(Math.sin(ownPose.yaw), Math.cos(ownPose.yaw)).multiplyScalar(travelSpeed);
            const count = landing.tricks.spin + landing.tricks.flip + landing.tricks.roll;
            const reward = rushRewardForTier(count >= 3 ? 3 : count === 2 ? 2 : 1);
            const score = landing.score + drivingTelemetry.airTime * 260;
            rush.current = {
              remaining: reward.duration,
              maxSpeed: reward.maxSpeed,
              tier: reward.tier,
            };
            velocity.multiplyScalar(
              Math.max(travelSpeed, Math.min(travelSpeed + reward.impulse, reward.maxSpeed)) /
                Math.max(travelSpeed, 1),
            );
            drivingTelemetry.boost = Math.min(100, drivingTelemetry.boost + count * 20);
            drivingTelemetry.driftScore += score;
            drivingTelemetry.combo = Math.min(
              8,
              Math.max(
                drivingTelemetry.combo + count,
                1 + Math.floor(drivingTelemetry.driftScore / 220),
              ),
            );
            drivingTelemetry.callout = landing.label;
            drivingTelemetry.calloutScore = score;
            drivingTelemetry.rewardTier = reward.tier;
            drivingTelemetry.rewardSequence++;
            rewardCalloutHold.current = 1;
            driftGrace.current = Math.max(driftGrace.current, reward.duration + 0.6);
            driftHold.current = 1;
          } else if (drivingTelemetry.airTime > 0.4) {
            const airScore = drivingTelemetry.airTime * 260;
            drivingTelemetry.driftScore += airScore;
            drivingTelemetry.callout = airCallout(drivingTelemetry.airTime);
            drivingTelemetry.calloutScore = airScore;
            drivingTelemetry.boost = Math.min(
              100,
              drivingTelemetry.boost + drivingTelemetry.airTime * 26,
            );
            driftGrace.current = 0.85;
          }

          drivingTelemetry.airTime = 0;
        }
      } else {
        const rise = ground - surface.current;

        const ramp = rise > 0 ? rampUnder(city, ownPose.x, ownPose.z, ground) : undefined;
        launchRamp = ramp;

        // A long frame on a steep launch still stores its climb rate. Only an
        // actual ledge should discard it and snap the wheels up without a jump.
        if (ground <= WALK_HEIGHT && surface.current <= WALK_HEIGHT && !ramp && structure === 0) {
          // Curbs load the suspension without becoming launch ramps.
          if (Math.abs(rise) > 0.032) {
            const jolt = (Math.min(1, velocity.length() / 20) * Math.abs(rise)) / WALK_HEIGHT;
            drivingTelemetry.impactPulse = Math.max(drivingTelemetry.impactPulse, jolt * 0.65);
            velocity.multiplyScalar(rise > 0 ? 1 - jolt * 0.065 : 1);
            suspensionSpeed.current -= Math.sign(rise) * jolt * 2.5;
          }

          if (onPavement) {
            velocity.multiplyScalar(Math.exp((-0.18 * d * support.y) / WALK_HEIGHT));
          }

          surface.current = ground;
          vertical.current = 0;
        } else if (rise > LEDGE_SNAP && !ramp) {
          surface.current = ground;
          vertical.current = 0;
        } else if (rise > -0.02) {
          // Climbing a slope stores the climb rate; that is what throws the car at the lip.
          vertical.current = Math.min(ramp?.launch ?? MAX_LAUNCH_SPEED, rise / d);
          surface.current = ground;
        } else if (vertical.current > 1.2 || rise < -0.6) {
          airborne.current = true;
          drivingTelemetry.airTime = 0;
          surface.current += vertical.current * d;
        } else {
          surface.current = ground;
          vertical.current = 0;
        }
      }

      // Hydraulic hop. Fired while a slope is already throwing the car upward, it stacks onto the
      // launch as an ollie: the timing skill that turns a small kicker into room for a trick.
      hopBuffer.current = Math.max(0, hopBuffer.current - d);
      hopCooldown.current = Math.max(0, hopCooldown.current - d);

      if (hopBuffer.current > 0 && !airborne.current && hopCooldown.current === 0) {
        const ollie = vertical.current > 2;
        vertical.current = Math.max(0, vertical.current) + (ollie ? OLLIE_BONUS : HOP_SPEED);
        airborne.current = true;
        drivingTelemetry.airTime = 0;
        hopBuffer.current = 0;
        hopCooldown.current = HOP_COOLDOWN;

        if (ollie && launchRamp?.kind === "kicker") {
          drivingTelemetry.callout = "LIP OLLIE!";
          drivingTelemetry.calloutScore = 150;
          drivingTelemetry.driftScore += 150;
          drivingTelemetry.rewardTier = 1;
          drivingTelemetry.rewardSequence++;
          rewardCalloutHold.current = 0.5;
        }
      }

      if (airborne.current && !wasAirborne) {
        tricks.current = createAirTricks();
        leapfrogged.current.clear();
        airKeys.current.clear();
      }

      if (leapfrogs > 0) {
        const score = 220 * leapfrogs;
        drivingTelemetry.boost = Math.min(100, drivingTelemetry.boost + leapfrogs * 20);
        drivingTelemetry.driftScore += score;
        drivingTelemetry.combo = Math.min(8, drivingTelemetry.combo + leapfrogs);
        drivingTelemetry.callout = "LEAPFROG!";
        drivingTelemetry.calloutScore = score;
        drivingTelemetry.rewardTier = 2;
        drivingTelemetry.rewardSequence++;
        rewardCalloutHold.current = 0.7;
        driftGrace.current = Math.max(driftGrace.current, 0.9);
        driftHold.current = 1;
      }

      ownPose.y = surface.current + RIDE_HEIGHT;
      drivingTelemetry.airborne = airborne.current;

      // Nose follows the slope on the ground and the arc in the air.
      const aheadX = ownPose.x + Math.sin(ownPose.yaw) * 2.6;
      const aheadZ = ownPose.z + Math.cos(ownPose.yaw) * 2.6;

      pitch.current = airborne.current
        ? -THREE.MathUtils.clamp(vertical.current / 30, -0.4, 0.4)
        : support.x -
          Math.atan2(
            groundHeightAt(city, aheadX, aheadZ, surface.current) -
              groundHeightAt(city, 2 * ownPose.x - aheadX, 2 * ownPose.z - aheadZ, surface.current),
            5.2,
          );

      forward.set(Math.sin(ownPose.yaw), Math.cos(ownPose.yaw));
      right.set(Math.cos(ownPose.yaw), -Math.sin(ownPose.yaw));
      const finalLongitudinal = velocity.dot(forward);
      const finalLateral = velocity.dot(right);
      const finalSpeed = velocity.length();

      const drifting =
        handling.skid === 0 &&
        !airborne.current &&
        finalSpeed > 10 &&
        Math.abs(finalLongitudinal) > 5 &&
        Math.abs(finalLateral) > Math.max(2.6, finalSpeed * 0.12);

      const soaring = airborne.current && drivingTelemetry.airTime > 0.3;

      if (drifting || soaring) {
        driftGrace.current = Math.max(driftGrace.current, 0.55);
        driftHold.current = 1;
        drivingTelemetry.driftScore += drifting
          ? Math.abs(finalLateral) * finalSpeed * d * 0.85
          : 150 * d;
        drivingTelemetry.combo = Math.min(8, 1 + Math.floor(drivingTelemetry.driftScore / 220));

        if (rewardCalloutHold.current === 0) {
          const chain = soaring ? trickLabel(tricks.current) : "";
          drivingTelemetry.callout = chain
            ? `${chain}…`
            : soaring
              ? "AIRBORNE!"
              : driftCallout(drivingTelemetry.driftScore);
          drivingTelemetry.calloutScore = chain
            ? trickScore(countTricks(tricks.current))
            : drivingTelemetry.driftScore;
        }
      } else if (driftGrace.current > 0) {
        driftGrace.current = Math.max(0, driftGrace.current - d);
      } else if (driftHold.current > 0) {
        driftHold.current = Math.max(0, driftHold.current - d);
      } else if (rewardCalloutHold.current === 0) {
        drivingTelemetry.driftScore = 0;
        drivingTelemetry.combo = 0;
        drivingTelemetry.callout = "";
        drivingTelemetry.calloutScore = 0;
      }

      if (handbrake && drifting && finalLongitudinal > 5) {
        driftCharge.current = addDriftCharge(driftCharge.current, finalLateral, finalSpeed, d);
      }

      if (airborne.current) {
        driftCharge.current = 0;
      }

      // Releasing Space cashes a controlled drift into a short, free burst.
      // The tiers make holding a clean line a risk/reward choice instead of
      // making the handbrake a permanently optimal steering button.
      if (previousHandbrake.current && !handbrake) {
        const reward = rushRewardForCharge(driftCharge.current);
        driftCharge.current = 0;

        if (reward) {
          rush.current = {
            remaining: reward.duration,
            maxSpeed: reward.maxSpeed,
            tier: reward.tier,
          };
          velocity.addScaledVector(
            forward,
            Math.max(0, Math.min(reward.impulse, reward.maxSpeed - finalLongitudinal)),
          );
          drivingTelemetry.driftScore += reward.score;
          drivingTelemetry.combo = Math.min(
            8,
            Math.max(drivingTelemetry.combo, 1 + Math.floor(drivingTelemetry.driftScore / 220)),
          );
          drivingTelemetry.callout = reward.label;
          drivingTelemetry.calloutScore = reward.score;
          drivingTelemetry.rewardTier = reward.tier;
          drivingTelemetry.rewardSequence++;
          rewardCalloutHold.current = 0.72;
          driftGrace.current = Math.max(driftGrace.current, reward.duration + 0.35);
          driftHold.current = 1;
        }
      }

      previousHandbrake.current = handbrake;

      if (nearMissAwards > 0) {
        const score = 170 + (nearMissAwards - 1) * 110;
        drivingTelemetry.boost = Math.min(100, drivingTelemetry.boost + nearMissAwards * 18);
        drivingTelemetry.driftScore += score;
        drivingTelemetry.combo = Math.min(
          8,
          Math.max(
            drivingTelemetry.combo + nearMissAwards,
            1 + Math.floor(drivingTelemetry.driftScore / 220),
          ),
        );
        drivingTelemetry.callout = nearMissAwards > 1 ? "THREAD THE NEEDLE!" : "CLOSE CALL!";
        drivingTelemetry.calloutScore = score;
        drivingTelemetry.rewardTier = nearMissAwards > 1 ? 3 : 2;
        drivingTelemetry.rewardSequence++;
        rewardCalloutHold.current = 0.82;
        driftGrace.current = Math.max(driftGrace.current, 0.9);
        driftHold.current = 1;
      }

      drivingTelemetry.drifting = drifting;
      drivingTelemetry.driftCharge = driftCharge.current;
      drivingTelemetry.driftTier = rushTierForCharge(driftCharge.current);
      drivingTelemetry.rushTier = rush.current.tier;
      drivingTelemetry.steer = flying ? steer : handling.steering;
      drivingTelemetry.throttle = throttle;
      drivingTelemetry.boosting = boosting;
      drivingTelemetry.tricking =
        airborne.current &&
        (tricks.current.spin.direction !== 0 ||
          tricks.current.flip.direction !== 0 ||
          tricks.current.roll.direction !== 0);
      wheelDrive.speed = finalLongitudinal;
    } else {
      velocity.set(0, 0);
      wheelDrive.speed = 0;
      driftGrace.current = 0;
      driftHold.current = 0;
      rewardCalloutHold.current = 0;
      driftCharge.current = 0;
      previousHandbrake.current = false;
      rush.current.remaining = 0;
      rush.current.tier = 0;
      nearMisses.current.clear();
      drivingTelemetry.drifting = false;
      drivingTelemetry.driftCharge = 0;
      drivingTelemetry.driftTier = 0;
      drivingTelemetry.rushTier = 0;
      drivingTelemetry.driftScore = 0;
      drivingTelemetry.callout = "";
      drivingTelemetry.calloutScore = 0;
      drivingTelemetry.combo = 0;
      drivingTelemetry.rewardTier = 0;
      drivingTelemetry.steer = 0;
      drivingTelemetry.throttle = 0;
      drivingTelemetry.braking = false;
      drivingTelemetry.boosting = false;
      drivingTelemetry.airborne = false;
      drivingTelemetry.airTime = 0;
      drivingTelemetry.draft = 0;
      drivingTelemetry.tricking = false;
      draftLeader.current = undefined;
      tricks.current = createAirTricks();
      pitch.current = 0;
    }

    ownPose.speed = velocity.length();
    cabVelocity.vx = velocity.x;
    cabVelocity.vz = velocity.y;

    if (group.current) {
      group.current.position.set(ownPose.x, ownPose.y, ownPose.z);
      group.current.rotation.y = ownPose.yaw;
    }

    if (visual.current) {
      const speedRatio = THREE.MathUtils.clamp(ownPose.speed / NORMAL_MAX_SPEED, 0, 1);

      const impactWobble =
        Math.sin(state.clock.elapsedTime * 42) * drivingTelemetry.impactPulse * 0.065;

      const { flip, roll } = tricks.current;

      // A trick drives the body directly. Afterwards the lean eases back from the nearest
      // equivalent angle, so a finished flip never unwinds a whole turn on the way back.
      if (roll.angle !== 0 || roll.direction !== 0) {
        visual.current.rotation.z = -roll.angle;
      } else {
        visual.current.rotation.z = THREE.MathUtils.lerp(
          wrapAngle(visual.current.rotation.z),
          (airborne.current ? 0 : curb.z) -
            drivingTelemetry.steer * speedRatio * 0.085 +
            impactWobble +
            handling.roll,
          Math.min(1, d * 10),
        );
      }

      if (flip.angle !== 0 || flip.direction !== 0) {
        visual.current.rotation.x = pitch.current + flip.angle;
      } else {
        visual.current.rotation.x = THREE.MathUtils.lerp(
          wrapAngle(visual.current.rotation.x),
          pitch.current +
            handling.pitch +
            (drivingTelemetry.braking
              ? 0.065 * Math.sign(wheelDrive.speed)
              : -drivingTelemetry.throttle * 0.035),
          Math.min(1, d * 9),
        );
      }

      // Damped spring for landing compression and rebound at raised curbs.
      const travel = airborne.current ? 0.038 : 0;
      const steps = Math.ceil(d * 120);

      for (let i = 0; i < steps; i++) {
        const step = d / steps;
        suspensionSpeed.current +=
          ((travel - wheelDrive.heave) * 315 - 15 * suspensionSpeed.current) * step;
        wheelDrive.heave = THREE.MathUtils.clamp(
          wheelDrive.heave + suspensionSpeed.current * step,
          -0.105,
          0.075,
        );
      }

      visual.current.position.y = wheelDrive.heave;
    }

    sent.current += d;

    if ((phase === "racing" || phase === "lobby") && sent.current >= 1 / TICK_HZ) {
      sent.current = 0;
      send({ t: "pos", ...ownPose });
    }
  });

  return { group, visual };
}
