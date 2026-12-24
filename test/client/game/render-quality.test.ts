import { PerformanceMonitor } from "@react-three/drei";
import { act, advance, createRoot } from "@react-three/fiber";
import { createElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type * as RenderQuality from "@/client/game/render-quality.ts";

const full = { dpr: [1, 1.5], ambientOcclusion: true };
const lowDensity = { dpr: 1, ambientOcclusion: true };
const noOcclusion = { dpr: 1, ambientOcclusion: false };

let quality: typeof RenderQuality;
let now: number;
let leaveRoom: () => Promise<void>;

/** Mount drei's real monitor in a real R3F frame loop; only the GPU and the clock are fake. */
async function enterRoom() {
  const target: EventTarget = Object.assign(new EventTarget(), { width: 1, height: 1, style: {} });
  // SAFETY: With an explicit size and renderer, R3F only uses the canvas as a map key.
  const canvas = target as HTMLCanvasElement;
  const root = createRoot(canvas);
  const gl = { render: () => {}, setPixelRatio: () => {}, setSize: () => {}, shadowMap: {} };

  await root.configure({
    gl,
    frameloop: "never",
    size: { width: 1, height: 1, top: 0, left: 0 },
  });
  await act(async () => {
    root.render(createElement(PerformanceMonitor, quality.slowFrameMonitor));
    await Promise.resolve();
  });
  leaveRoom = () =>
    act(async () => {
      root.unmount();
      await Promise.resolve();
    });
}

function play(fps: number, seconds: number) {
  const end = now + seconds * 1000;

  while (now < end) {
    now += 1000 / fps;
    advance(now);
  }
}

function freeze(seconds: number) {
  now += seconds * 1000;
  advance(now);
}

beforeEach(async () => {
  now = 1000;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.resetModules();
  quality = await import("@/client/game/render-quality.ts");
  await enterRoom();
});

afterEach(async () => {
  await leaveRoom();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("sustained slow frames lower pixel density first, then occlusion, then nothing more", () => {
  play(10, 4);
  expect(quality.getRenderQuality()).toEqual(full);
  play(10, 3);
  expect(quality.getRenderQuality()).toEqual(lowDensity);
  play(10, 7);
  expect(quality.getRenderQuality()).toEqual(noOcclusion);
  play(10, 60);
  expect(quality.getRenderQuality()).toEqual(noOcclusion);
});

test.each([30, 60, 144])("a steady %i FPS keeps full quality", (fps) => {
  play(fps, 60);
  expect(quality.getRenderQuality()).toEqual(full);
});

test("a join freeze and the rough seconds after it keep full quality", () => {
  freeze(4.5);
  play(8, 2);
  play(60, 60);
  expect(quality.getRenderQuality()).toEqual(full);
});

test("repeated short stutters keep full quality", () => {
  for (let i = 0; i < 20; i++) {
    play(10, 1);
    play(60, 4);
  }

  expect(quality.getRenderQuality()).toEqual(full);
});

test("quality never climbs back, even after recovering or entering another room", async () => {
  play(10, 7);
  play(144, 60);
  expect(quality.getRenderQuality()).toEqual(lowDensity);
  await leaveRoom();
  await enterRoom();
  play(60, 60);
  expect(quality.getRenderQuality()).toEqual(lowDensity);
});
