type Heading = { x: number; z: number; yaw: number };

type MovingCar = Heading & { speed: number };

/** The pocket of still air behind a car, measured in its own frame. */
export const SLIPSTREAM = {
  minSpeed: 16,
  nearest: 3,
  farthest: 22,
  halfWidth: 2.4,
  /** Following a car only counts while pointing roughly the same way. */
  heading: 0.45,
} as const;

/** Shortest draft that pays out when the driver pulls out of it. */
export const SLINGSHOT_MIN_DRAFT = 0.5;

/** Longest draft that keeps adding to the payout. */
export const MAX_DRAFT = 2;

export function inSlipstream(own: MovingCar, leader: Heading) {
  if (own.speed < SLIPSTREAM.minSpeed) {
    return false;
  }

  const forwardX = Math.sin(leader.yaw);
  const forwardZ = Math.cos(leader.yaw);
  const dx = own.x - leader.x;
  const dz = own.z - leader.z;
  const behind = -(dx * forwardX + dz * forwardZ);
  const beside = dx * forwardZ - dz * forwardX;
  const turn = Math.atan2(Math.sin(own.yaw - leader.yaw), Math.cos(own.yaw - leader.yaw));

  return (
    behind >= SLIPSTREAM.nearest &&
    behind <= SLIPSTREAM.farthest &&
    Math.abs(beside) <= SLIPSTREAM.halfWidth &&
    Math.abs(turn) <= SLIPSTREAM.heading
  );
}

/**
 * A slingshot needs a swerve: the leader is still alongside or just ahead, but the car has moved
 * out of its wake. Dropping back out of range or braking away pays nothing.
 */
export function pulledOutOfSlipstream(own: Heading, leader: Heading) {
  const forwardX = Math.sin(leader.yaw);
  const forwardZ = Math.cos(leader.yaw);
  const dx = own.x - leader.x;
  const dz = own.z - leader.z;
  const behind = -(dx * forwardX + dz * forwardZ);
  const beside = dx * forwardZ - dz * forwardX;

  return behind <= SLIPSTREAM.farthest && behind >= -6 && Math.abs(beside) > SLIPSTREAM.halfWidth;
}

export type Slingshot = { impulse: number; score: number; duration: number; maxSpeed: number };

/** Pulling out of a held draft converts it into a burst that grows with the time spent tucked in. */
export function slingshotFor(draftSeconds: number): Slingshot | undefined {
  if (draftSeconds < SLINGSHOT_MIN_DRAFT) {
    return undefined;
  }

  const held = Math.min(MAX_DRAFT, draftSeconds);

  return {
    impulse: 6 + held * 4,
    score: Math.round(120 + held * 90),
    duration: 0.6 + held * 0.3,
    maxSpeed: 46 + held * 4,
  };
}
