import { CAR_ORIGIN_HEIGHT } from "../../shared/vehicle";

export type CarPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
};

export const ownPose: CarPose = { x: 0, y: CAR_ORIGIN_HEIGHT, z: 0, yaw: 0, speed: 0 };

/** Actual camera view azimuth, published by ChaseCamera for screen-space guidance. */
export const cameraPose = { yaw: 0 };

/** World-space travel used to anticipate the cab even during a drift. */
export const cabVelocity = { vx: 0, vz: 0 };

/** Wheels counter the sprung body motion, keeping tyre contact at road height. */
export const wheelDrive = { speed: 0, heave: 0 };

export const RECOVERY_SECONDS = 1.6;

/** UI and keyboard share one request; the frame loop owns the actual recovery. */
export const drivingRequests = { recovery: 0, propDrag: 0 };

export const requestCarRecovery = () => {
  drivingRequests.recovery++;
};

type DrivingTelemetry = {
  boost: number;
  drifting: boolean;
  driftScore: number;
  /** Skill charge earned by holding a real drift, capped by arcadeRewards. */
  driftCharge: number;
  driftTier: 0 | 1 | 2 | 3;
  /** Active drift-release burst tier; 0 when no delivery rush is running. */
  rushTier: 0 | 1 | 2 | 3;
  callout: string;
  /** Score shown beside the active callout, separate from the running combo total. */
  calloutScore: number;
  combo: number;
  /** Monotonic counter used by audio without coupling it to the renderer. */
  rewardSequence: number;
  rewardTier: 0 | 1 | 2 | 3;
  impactPulse: number;
  steer: number;
  throttle: number;
  braking: boolean;
  boosting: boolean;
  airborne: boolean;
  /** Seconds since the wheels left the ground; 0 while grounded. */
  airTime: number;
  padPulse: number;
  boostPadIndex: number;
  recoverySeconds: number;
  /** Lets the chase camera snap to the recovered car instead of crossing buildings. */
  recoverySequence: number;
  /** Seconds spent tucked into another car's slipstream; pulling out converts it to a slingshot. */
  draft: number;
  /** True while a spin, flip or roll is mid-rotation and the car must not touch down yet. */
  tricking: boolean;
};

// Stable and mutable by design: frame-loop consumers can read telemetry
// without forcing React to render at the simulation frame rate.
const initialTelemetry: DrivingTelemetry = {
  boost: 100,
  drifting: false,
  driftScore: 0,
  driftCharge: 0,
  driftTier: 0,
  rushTier: 0,
  callout: "",
  calloutScore: 0,
  combo: 0,
  rewardSequence: 0,
  rewardTier: 0,
  impactPulse: 0,
  steer: 0,
  throttle: 0,
  braking: false,
  boosting: false,
  airborne: false,
  airTime: 0,
  padPulse: 0,
  boostPadIndex: -1,
  recoverySeconds: 0,
  recoverySequence: 0,
  draft: 0,
  tricking: false,
};

export const drivingTelemetry: DrivingTelemetry = { ...initialTelemetry };

export function resetTelemetry() {
  drivingRequests.propDrag = 0;
  const { rewardSequence, recoverySequence } = drivingTelemetry;
  Object.assign(drivingTelemetry, initialTelemetry, { rewardSequence, recoverySequence });
}

/** Advance HUD timers and return the bounded step for driving physics. */
export function advanceDrivingTimers(dt: number) {
  const d = Math.min(dt, 0.05);
  // Reset follows elapsed time. Ignore sub-nanosecond rounding left at the boundary.
  const remaining = drivingTelemetry.recoverySeconds - dt;
  drivingTelemetry.recoverySeconds = remaining > 1e-9 ? remaining : 0;

  drivingTelemetry.padPulse = Math.max(0, drivingTelemetry.padPulse - d);
  drivingTelemetry.impactPulse = Math.max(0, drivingTelemetry.impactPulse - d * 2.8);

  return d;
}

/** World-space contact shared by the sound and spark emitters. */
export const impact = { sequence: 0, x: 0, y: 0, z: 0, nx: 0, nz: 0, strength: 0, landing: false };

export function reportImpact(
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  speed: number,
  landing = false,
) {
  const strength = Math.min(1, speed / 30);

  if (
    speed < 3 ||
    (drivingTelemetry.impactPulse > 0.1 && strength < drivingTelemetry.impactPulse)
  ) {
    return;
  }

  drivingTelemetry.impactPulse = strength;
  impact.x = x;
  impact.y = y;
  impact.z = z;
  impact.nx = nx;
  impact.nz = nz;
  impact.strength = strength;
  impact.landing = landing;
  impact.sequence++;
}
