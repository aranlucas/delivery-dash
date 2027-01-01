import { expect, test, afterEach } from "vitest";
import { replay, resetLab, useLab, stock, signPose } from "@/client/game/drive-lab";
import { drivingTelemetry, impact, ownPose } from "@/client/game/driving-state";

const initialPose = { ...ownPose };
const initialHit = { ...impact };

afterEach(() => {
  Object.assign(ownPose, initialPose);
  Object.assign(impact, initialHit);
  signPose.detached = false;
  resetLab();
});

test("slow motion plays the recorded approach without rewinding the live cab", () => {
  ownPose.speed = 25;

  for (let i = 0; i < 60; i++) {
    ownPose.z = i;
    replay.record(0.05);
  }

  signPose.detached = true;
  ownPose.speed = 0;
  Object.assign(impact, { sequence: impact.sequence + 1, strength: 1, landing: false });

  for (let i = 0; i < 20; i++) {
    replay.record(0.05);
  }

  expect(useLab.getState().ready).toBe(true);
  ownPose.z = 500;
  useLab.setState({ playing: true });
  replay.advance(0.5);
  expect(replay.view.pose.z).toBeLessThan(59);
  expect(replay.view.pose.speed).toBe(25);
  expect(replay.view.sign.detached).toBe(false);
  expect(ownPose.z).toBe(500);
  replay.advance(5);
  expect(replay.view.sign.detached).toBe(true);
  expect(replay.view.pose.speed).toBe(0);
  replay.advance(8);
  expect(useLab.getState().playing).toBe(false);
});

test("leaving a session restores stock handling and clears the replay prompt", () => {
  useLab.setState({ tuning: { ...stock, gravity: 22 }, ready: true, sky: "Storm" });
  signPose.detached = false;
  resetLab();
  expect(useLab.getState()).toEqual({ tuning: stock, sky: "Cycle", ready: false, playing: false });
});

test("a crash in the lobby does not offer a replay once the race starts", () => {
  replay.record(0.05);
  Object.assign(impact, { sequence: impact.sequence + 1, strength: 1, landing: false });
  // The countdown puts the car back on the grid before recording resumes.
  drivingTelemetry.recoverySequence++;

  for (let i = 0; i < 40; i++) {
    replay.record(0.05);
  }

  expect(useLab.getState().ready).toBe(false);
});
