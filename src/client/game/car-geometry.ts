import { CAR_ORIGIN_HEIGHT } from "../../shared/vehicle";

/** Wheel layout shared by gameplay placement. Body loft lives in the Blender asset script. */
type ProfilePoint = [number, number];

type CarSpec = {
  length: number;
  width: number;
  /** Stations: [position along body, width scale]. */
  profile: ProfilePoint[];
  wheelRadius: number;
  wheelWidth: number;
  axleInset: number;
  arch: number;
};

const SEDAN_PROFILE: ProfilePoint[] = [
  [0, 0.78],
  [0.06, 0.92],
  [0.2, 1],
  [0.5, 1],
  [0.78, 1],
  [0.92, 0.93],
  [1, 0.8],
];

const TAXI_SPEC: CarSpec = {
  length: 5.2,
  width: 2.5,
  profile: SEDAN_PROFILE,
  wheelRadius: 0.46,
  wheelWidth: 0.42,
  axleInset: 0.24,
  arch: 0.1,
};

const SEDAN_SPEC: CarSpec = TAXI_SPEC;

const VAN_SPEC: CarSpec = {
  ...TAXI_SPEC,
  length: 5.6,
  width: 2.6,
  profile: [
    [0, 0.86],
    [0.08, 0.98],
    [0.3, 1],
    [0.62, 1],
    [0.66, 1],
    [0.84, 0.98],
    [0.94, 0.92],
    [1, 0.82],
  ],
};

const HATCH_SPEC: CarSpec = {
  ...TAXI_SPEC,
  length: 4.2,
  width: 2.35,
  profile: [
    [0, 0.82],
    [0.08, 0.95],
    [0.26, 1],
    [0.6, 1],
    [0.86, 0.96],
    [1, 0.82],
  ],
};

const SPORTS_SPEC: CarSpec = {
  ...TAXI_SPEC,
  length: 5,
  width: 2.62,
  arch: 0.14,
  profile: [
    [0, 0.84],
    [0.08, 0.96],
    [0.26, 1],
    [0.55, 1],
    [0.82, 0.98],
    [1, 0.82],
  ],
};

export type CarKind = "taxi" | "sedan" | "van" | "hatch" | "sports";

/** Silhouettes dealt to rival cars; the taxi is reserved for the player. */
const RIVAL_KINDS: CarKind[] = ["sedan", "hatch", "sports", "van"];

export const rivalKindFor = (id: string) => {
  let hash = 0;

  for (let index = 0; index < id.length; index++) {
    // Rival IDs are hashed by UTF-16 code unit. Math.imul wraps to 32 bits so the low bits stay
    // well distributed; an unwrapped double product is always a multiple of four.
    // oxlint-disable-next-line unicorn/prefer-code-point
    hash = (Math.imul(hash, 31) + id.charCodeAt(index)) >>> 0;
  }

  return RIVAL_KINDS[hash % RIVAL_KINDS.length];
};

export const CAR_SPECS: Record<CarKind, CarSpec> = {
  taxi: TAXI_SPEC,
  sedan: SEDAN_SPEC,
  van: VAN_SPEC,
  hatch: HATCH_SPEC,
  sports: SPORTS_SPEC,
};

const bump = (position: number, center: number, spread: number) =>
  Math.max(0, 1 - ((position - center) / spread) ** 2);

function bodyHalfWidth(spec: CarSpec, position: number) {
  let widthScale = spec.profile.at(-1)?.[1] ?? 1;

  for (let index = 0; index < spec.profile.length - 1; index++) {
    const [start, startWidth] = spec.profile[index];
    const [end, endWidth] = spec.profile[index + 1];

    if (position < start || position > end) {
      continue;
    }

    const progress = end === start ? 0 : (position - start) / (end - start);
    widthScale = startWidth + (endWidth - startWidth) * progress;
    break;
  }

  const flare =
    spec.arch * (bump(position, spec.axleInset, 0.15) + bump(position, 1 - spec.axleInset, 0.15));

  return (spec.width / 2) * widthScale + flare;
}

type WheelPosition = [number, number, number];

export function wheelPositions(spec: CarSpec): WheelPosition[] {
  const y = spec.wheelRadius - CAR_ORIGIN_HEIGHT;
  const frontPosition = 1 - spec.axleInset;
  const rearPosition = spec.axleInset;
  const front = -spec.length / 2 + frontPosition * spec.length;
  const rear = -spec.length / 2 + rearPosition * spec.length;
  const frontX = bodyHalfWidth(spec, frontPosition) - spec.wheelWidth * 0.3;
  const rearX = bodyHalfWidth(spec, rearPosition) - spec.wheelWidth * 0.3;

  return [
    [-frontX, y, front],
    [frontX, y, front],
    [-rearX, y, rear],
    [rearX, y, rear],
  ];
}
