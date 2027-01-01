import { create } from "zustand";
import { trafficCars } from "./traffic";
import { impact, ownPose, drivingTelemetry, wheelDrive } from "./driving-state";

export const stock = { gravity: 46, grip: 1, suspension: 1, power: 1, bounce: 0.46 };
export const skies = ["Cycle", "Day", "Sunset", "Night", "Storm"] as const;

type Lab = { tuning: typeof stock; sky: (typeof skies)[number]; ready: boolean; playing: boolean };

const initial: Lab = { tuning: stock, sky: "Cycle", ready: false, playing: false };
export const useLab = create<Lab>(() => initial);
export const atmosphere = { wet: 0, light: 1, sunset: 0 };

export const resetLab = () => {
  replay.clear();
  useLab.setState(initial);
  atmosphere.wet = 0;
};

export const signPose = { detached: false, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };

function frame() {
  return {
    time: 0,
    sign: { ...signPose },
    angles: new Float32Array(4),
    steer: 0,
    pose: { ...ownPose },
    fleet: trafficCars.map((car) => ({ ...car })),
  };
}

type Frame = ReturnType<typeof frame>;

/** Capture at most four seconds. Playback only feeds render transforms. */
export class CrashRecorder {
  private frames: Frame[] = [];
  private cursor = 0;
  private elapsed = 0;
  private last = -1;
  private end = Infinity;
  private sequence = impact.sequence;
  private recovery = drivingTelemetry.recoverySequence;
  private clip: Frame[] = [];
  private playhead = 0;
  private index = 0;
  readonly view = frame();
  active = false;

  clear() {
    this.frames = [];
    this.cursor = 0;
    this.clip = [];
    this.index = 0;
    this.active = false;
    this.end = Infinity;
    this.playhead = 0;
    this.sequence = impact.sequence;
  }

  record(dt: number) {
    this.elapsed += dt;

    if (this.recovery !== drivingTelemetry.recoverySequence) {
      this.recovery = drivingTelemetry.recoverySequence;
      // A crash from before the reset, such as one in the lobby, is not in the new recording.
      this.sequence = impact.sequence;
      this.frames = [];
      this.cursor = 0;
      this.end = Infinity;
    }

    if (impact.sequence !== this.sequence) {
      this.sequence = impact.sequence;

      if (!impact.landing && impact.strength >= 0.58 && this.end === Infinity) {
        this.end = this.elapsed + 0.75;
      }
    }

    if (this.elapsed - this.last < 1 / 32) {
      return;
    }

    this.last = this.elapsed;
    const sample = (this.frames[this.cursor] ??= frame());
    this.cursor = (this.cursor + 1) % 128;
    sample.time = this.elapsed;
    Object.assign(sample.pose, ownPose);
    Object.assign(sample.sign, signPose);
    sample.angles.set(wheelDrive.angles);
    sample.steer = wheelDrive.steering;

    for (const [i, car] of trafficCars.entries()) {
      Object.assign((sample.fleet[i] ??= { ...car }), car);
    }

    if (this.elapsed >= this.end) {
      this.clip = this.frames
        .filter((item) => item.time >= this.end - 3.5)
        .toSorted((a, b) => a.time - b.time)
        .map((item) => ({
          time: item.time,
          sign: { ...item.sign },
          steer: item.steer,
          angles: item.angles.slice(),
          pose: { ...item.pose },
          fleet: item.fleet.map((car) => ({ ...car })),
        }));
      this.end = Infinity;
      useLab.setState({ ready: true });
    }
  }

  advance(dt: number) {
    if (!useLab.getState().playing || this.clip.length < 2) {
      this.active = false;
      this.playhead = 0;
      this.index = 0;

      return;
    }

    this.active = true;
    this.playhead += dt * 0.55;
    const time = this.clip[0].time + this.playhead;

    while (this.index + 1 < this.clip.length && this.clip[this.index + 1].time <= time) {
      this.index++;
    }

    const a = this.clip[this.index];
    const b = this.clip[this.index + 1];

    if (!b) {
      this.active = false;
      this.index = 0;
      this.playhead = 0;
      useLab.setState({ playing: false });

      return;
    }

    const f = (time - a.time) / (b.time - a.time);
    const pose = this.view.pose;
    Object.assign(this.view.sign, a.sign);
    this.view.steer = a.steer;

    for (let i = 0; i < 4; i++) {
      this.view.angles[i] = a.angles[i] + (b.angles[i] - a.angles[i]) * f;
    }

    pose.speed = a.pose.speed + (b.pose.speed - a.pose.speed) * f;
    pose.x = a.pose.x + (b.pose.x - a.pose.x) * f;
    pose.y = a.pose.y + (b.pose.y - a.pose.y) * f;
    pose.z = a.pose.z + (b.pose.z - a.pose.z) * f;
    pose.yaw = a.pose.yaw + (b.pose.yaw - a.pose.yaw) * f;
    this.view.time = this.playhead;

    for (const [i, car] of a.fleet.entries()) {
      const next = b.fleet[i] ?? car;
      const out = (this.view.fleet[i] ??= { ...car });
      const mix = Math.hypot(next.x - car.x, next.z - car.z) > 20 ? 0 : f;
      out.x = car.x + (next.x - car.x) * mix;
      out.z = car.z + (next.z - car.z) * mix;
      out.yaw = car.yaw + (next.yaw - car.yaw) * mix;
    }
  }
}

export const replay = new CrashRecorder();
