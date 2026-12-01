const TAU = Math.PI * 2;

/** Radians per second. A small kicker gives about a second of air: enough for one of anything. */
export const TRICK_RATES = { spin: 7, flip: 7.5, roll: 8.5 } as const;

/** How far short of (or past) a full turn the wheels may meet the road and still count as upright. */
export const LANDING_TOLERANCE = 0.55;

/** A spun car must also point within this of where it is travelling, or it lands sideways. */
export const HEADING_TOLERANCE = 0.8;

export type TrickAxis = keyof typeof TRICK_RATES;

type Direction = -1 | 0 | 1;

type AxisState = {
  /** Signed angle turned since takeoff. */
  angle: number;
  /** Committed direction of the turn in progress; 0 while the axis rests on a full turn. */
  direction: Direction;
  /** Direction of the most recent turn, which names it (front flip versus backflip). */
  last: Direction;
};

export type AirTricks = Record<TrickAxis, AxisState>;

export type AirTrickInput = Record<TrickAxis, Direction>;

export const createAirTricks = (): AirTricks => ({
  spin: { angle: 0, direction: 0, last: 0 },
  flip: { angle: 0, direction: 0, last: 0 },
  roll: { angle: 0, direction: 0, last: 0 },
});

/** Angle left before the turn in progress lands on its next full rotation. */
function remaining(axis: AxisState) {
  if (axis.direction === 0) {
    return 0;
  }

  const progress = (((axis.angle * axis.direction) % TAU) + TAU) % TAU;

  return progress === 0 ? 0 : TAU - progress;
}

const fullTurns = (axis: AxisState) => Math.round(Math.abs(axis.angle) / TAU);

/**
 * Advance every axis. A tapped trick commits to a whole rotation: once started it keeps turning
 * until the next full turn, and holding the input chains another. Returns the yaw change a spin
 * applies to the car itself; flips and rolls are carried by the body only.
 */
export function stepAirTricks(tricks: AirTricks, input: AirTrickInput, seconds: number): number {
  let yaw = 0;

  for (const name of ["spin", "flip", "roll"] as const) {
    const axis = tricks[name];

    if (axis.direction === 0 && input[name] !== 0) {
      axis.direction = input[name];
      axis.last = input[name];
    }

    if (axis.direction === 0) {
      continue;
    }

    const left = remaining(axis);
    let step = TRICK_RATES[name] * seconds;

    // Reaching a full turn with the input released settles the axis exactly upright.
    if (step >= left && input[name] !== axis.direction) {
      step = left;
      axis.angle = Math.round(axis.angle / TAU) * TAU;
      axis.direction = 0;
    } else {
      axis.angle += axis.direction * step;
    }

    if (name === "spin") {
      yaw += (axis.direction || axis.last) * step;
    }
  }

  return yaw;
}

export type TrickCount = Record<TrickAxis, number>;

export type TrickLanding =
  | { kind: "none" }
  | { kind: "wipeout" }
  | {
      kind: "clean";
      tricks: TrickCount;
      label: string;
      score: number;
      /** Yaw still owed to finish a nearly complete spin, so the car lands square. */
      spinCorrection: number;
    };

/** Running name of everything completed so far, e.g. "720 + BACKFLIP". Empty before any trick. */
export function trickLabel(tricks: AirTricks, counts: TrickCount = countTricks(tricks)) {
  const parts: string[] = [];

  if (counts.spin) {
    parts.push(String(counts.spin * 360));
  }

  if (counts.flip) {
    const name = tricks.flip.last > 0 ? "FRONTFLIP" : "BACKFLIP";
    parts.push(counts.flip > 1 ? `${counts.flip}× ${name}` : name);
  }

  if (counts.roll) {
    parts.push(counts.roll > 1 ? `${counts.roll}× BARREL ROLL` : "BARREL ROLL");
  }

  return parts.join(" + ");
}

const TRICK_SCORES: TrickCount = { spin: 300, flip: 450, roll: 400 };

/** Mixing axes pays a multiplier; repeating one only adds. */
export function trickScore(counts: TrickCount) {
  const axes = (["spin", "flip", "roll"] as const).filter((name) => counts[name] > 0);
  const base = axes.reduce((sum, name) => sum + counts[name] * TRICK_SCORES[name], 0);

  return base * Math.max(1, axes.length);
}

export function countTricks(tricks: AirTricks): TrickCount {
  return {
    spin: fullTurns(tricks.spin),
    flip: fullTurns(tricks.flip),
    roll: fullTurns(tricks.roll),
  };
}

/**
 * Judge the touchdown. Every axis must be within LANDING_TOLERANCE of upright (a turn that has
 * barely started also counts as upright), and a spun car must face its direction of travel.
 * `travelYaw` is the heading of the car's momentum, or undefined when it is too slow to matter.
 */
export function landAirTricks(
  tricks: AirTricks,
  yaw: number,
  travelYaw: number | undefined,
): TrickLanding {
  let spinCorrection = 0;

  for (const name of ["spin", "flip", "roll"] as const) {
    const axis = tricks[name];

    if (axis.direction === 0) {
      continue;
    }

    const left = remaining(axis);
    const done = TAU - left;

    if (left <= LANDING_TOLERANCE) {
      axis.angle += axis.direction * left;

      if (name === "spin") {
        spinCorrection = axis.direction * left;
      }
    } else if (done <= LANDING_TOLERANCE) {
      axis.angle -= axis.direction * done;

      if (name === "spin") {
        spinCorrection = -axis.direction * done;
      }
    } else {
      return { kind: "wipeout" };
    }

    axis.direction = 0;
  }

  const counts = countTricks(tricks);
  const facing = yaw + spinCorrection;

  if (
    counts.spin > 0 &&
    travelYaw !== undefined &&
    Math.abs(Math.atan2(Math.sin(travelYaw - facing), Math.cos(travelYaw - facing))) >
      HEADING_TOLERANCE
  ) {
    return { kind: "wipeout" };
  }

  if (counts.spin + counts.flip + counts.roll === 0) {
    return { kind: "none" };
  }

  return {
    kind: "clean",
    tricks: counts,
    label: `${trickLabel(tricks, counts)}!`,
    score: trickScore(counts),
    spinCorrection,
  };
}
