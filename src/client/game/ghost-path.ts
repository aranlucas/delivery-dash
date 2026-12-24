/** A recorded drive: poses on a fixed clock, so playback is the same at any frame rate. */
export type GhostPose = { x: number; y: number; z: number; yaw: number };

export const SAMPLE_MS = 100;

/** Whole centimetres and milliradians: x, y, z, yaw for each sample. */
export const SAMPLE_FIELDS = 4;

/** Five minutes. A longer run still counts, but its ghost stops being drawn here. */
export const MAX_SAMPLES = 3000;

/** No car covers this in one sample, so the car was reset with R: cut to the new spot. */
const RESET_DISTANCE = 10;

/** Where the ghost is now, for the HUD and minimap. Kept out of remotePositions: no slipstream. */
export const ghostPose = { active: false, x: 0, y: 0, z: 0, yaw: 0 };

function mixPose(from: GhostPose, to: GhostPose, mix: number, out: GhostPose) {
  const { x, y, z, yaw } = from;
  const turn = Math.atan2(Math.sin(to.yaw - yaw), Math.cos(to.yaw - yaw));
  const jumped = Math.hypot(to.x - x, to.y - y, to.z - z) > RESET_DISTANCE;
  const amount = jumped ? Math.round(mix) : mix;
  out.x = x + (to.x - x) * amount;
  out.y = y + (to.y - y) * amount;
  out.z = z + (to.z - z) * amount;
  out.yaw = yaw + turn * amount;
}

type Recorder = {
  path: number[];
  /** Race time and pose of the previous frame. */
  at: number;
  pose?: GhostPose;
};

export const createRecorder = (): Recorder => ({ path: [], at: 0 });

const sample: GhostPose = { x: 0, y: 0, z: 0, yaw: 0 };

/** Call every frame. Samples land on the fixed clock between this frame's pose and the last. */
export function recordPose(recorder: Recorder, elapsedMs: number, pose: GhostPose) {
  const { path } = recorder;
  const from = recorder.pose ?? pose;
  const span = elapsedMs - recorder.at;

  while (path.length < MAX_SAMPLES * SAMPLE_FIELDS) {
    const due = (path.length / SAMPLE_FIELDS) * SAMPLE_MS;

    if (due > elapsedMs) {
      break;
    }

    mixPose(from, pose, span > 0 ? (due - recorder.at) / span : 1, sample);
    path.push(
      Math.round(sample.x * 100),
      Math.round(sample.y * 100),
      Math.round(sample.z * 100),
      Math.round(Math.atan2(Math.sin(sample.yaw), Math.cos(sample.yaw)) * 1000),
    );
  }

  recorder.at = elapsedMs;
  recorder.pose ??= { ...pose };
  recorder.pose.x = pose.x;
  recorder.pose.y = pose.y;
  recorder.pose.z = pose.z;
  recorder.pose.yaw = pose.yaw;
}

const readSample = (path: readonly number[], index: number, out: GhostPose) => {
  const offset = index * SAMPLE_FIELDS;
  out.x = path[offset] / 100;
  out.y = path[offset + 1] / 100;
  out.z = path[offset + 2] / 100;
  out.yaw = path[offset + 3] / 1000;
};

const before: GhostPose = { x: 0, y: 0, z: 0, yaw: 0 };

const after: GhostPose = { x: 0, y: 0, z: 0, yaw: 0 };

/** Writes the pose at a race time into `out`; false before the start or once the path has ended. */
export function poseAt(path: readonly number[], elapsedMs: number, out: GhostPose): boolean {
  const position = elapsedMs / SAMPLE_MS;
  const index = Math.floor(position);

  if (index < 0 || index + 1 >= path.length / SAMPLE_FIELDS) {
    return false;
  }

  readSample(path, index, before);
  readSample(path, index + 1, after);
  mixPose(before, after, position - index, out);

  return true;
}
