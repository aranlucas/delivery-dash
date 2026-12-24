import assert from "node:assert/strict";
import { test } from "vitest";
import {
  MAX_SAMPLES,
  SAMPLE_FIELDS,
  createRecorder,
  poseAt,
  recordPose,
  type GhostPose,
} from "@/client/game/ghost-path.ts";

type Frame = [elapsedMs: number, pose: GhostPose];

const pose = (x: number, z = 0, yaw = 0): GhostPose => ({ x, y: 0.8, z, yaw });

function record(frames: Frame[]) {
  const recorder = createRecorder();

  for (const [elapsedMs, frame] of frames) {
    recordPose(recorder, elapsedMs, frame);
  }

  return recorder.path;
}

/** A 40 m/s sweep around a 60 m circle, seen at a given frame rate. */
function sweep(fps: number, seconds: number) {
  return record(
    Array.from({ length: seconds * fps + 1 }, (_, frame) => {
      const angle = (40 * frame) / fps / 60;

      return [(frame * 1000) / fps, pose(60 * Math.sin(angle), 60 * Math.cos(angle), angle)];
    }),
  );
}

function replay(path: number[], elapsedMs: number) {
  const out = pose(Number.NaN);

  return poseAt(path, elapsedMs, out) ? out : undefined;
}

test("a drive recorded at 30 or 144 fps replays in the same place at the same time", () => {
  const slow = sweep(30, 6);
  const fast = sweep(144, 6);
  assert.equal(slow.length, fast.length, "the saved size does not depend on frame rate");

  for (let elapsedMs = 0; elapsedMs < 5900; elapsedMs += 37) {
    const a = replay(slow, elapsedMs);
    const b = replay(fast, elapsedMs);
    assert.ok(a && b);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.05, `${elapsedMs} ms`);
    const angle = (40 * elapsedMs) / 1000 / 60;
    assert.ok(Math.hypot(b.x - 60 * Math.sin(angle), b.z - 60 * Math.cos(angle)) < 0.1);
  }
});

test("a stalled frame does not shift the rest of the replay in time", () => {
  const path = record([
    [0, pose(0)],
    [700, pose(7)],
    [1000, pose(10)],
  ]);

  assert.equal(replay(path, 350)?.x, 3.5);
  assert.equal(replay(path, 850)?.x, 8.5);
});

test("a heading turns the short way through south", () => {
  const path = record([
    [0, pose(0, 0, Math.PI - 0.1)],
    [100, pose(1, 0, Math.PI + 0.1)],
    [200, pose(2, 0, Math.PI + 0.1)],
  ]);

  const yaw = replay(path, 50)?.yaw ?? 0;
  assert.ok(Math.cos(yaw) < -0.999, `faces south halfway through, got ${yaw}`);
});

test("a reset with R cuts to the new street instead of sliding through buildings", () => {
  const frames: Frame[] = [];

  for (let elapsedMs = 0; elapsedMs <= 1000; elapsedMs += 16) {
    frames.push([elapsedMs, pose(elapsedMs < 450 ? 0 : 30)]);
  }

  const path = record(frames);

  for (let elapsedMs = 0; elapsedMs < 900; elapsedMs += 5) {
    const x = replay(path, elapsedMs)?.x;
    assert.ok(x === 0 || x === 30, `at ${elapsedMs} ms the ghost was at ${x ?? "no pose"}`);
  }
});

test("a replay has no pose before the start or after the path ends", () => {
  const path = record([
    [0, pose(0)],
    [300, pose(3)],
  ]);

  assert.equal(replay(path, -1), undefined);
  assert.ok(replay(path, 299));
  assert.equal(replay(path, 300), undefined);
  assert.equal(replay([], 0), undefined);
});

test("an abandoned car cannot grow the recording without limit", () => {
  const path = record([
    [0, pose(0)],
    [3_600_000, pose(1)],
  ]);

  assert.equal(path.length, MAX_SAMPLES * SAMPLE_FIELDS);
});
