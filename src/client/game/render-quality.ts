import type { PerformanceMonitorProps } from "@react-three/drei";
import { create } from "zustand";

interface QualityLevel {
  dpr: number | [min: number, max: number];
  ambientOcclusion: boolean;
}

/** Best first. Each step gives up the detail that costs a weak GPU the most for the least visible loss. */
const LEVELS: QualityLevel[] = [
  { dpr: [1, 1.5], ambientOcclusion: true },
  { dpr: 1, ambientOcclusion: true },
  { dpr: 1, ambientOcclusion: false },
];

interface QualityState {
  level: number;
}

/**
 * Lives outside the room state so a rematch or a new room keeps the level this device settled on.
 * It only ever goes down: raising it again would bring the slow frames back and make it flicker.
 */
const useQualityLevel = create<QualityState>(() => ({ level: 0 }));

const currentQuality = ({ level }: QualityState) => LEVELS[level];

export const useRenderQuality = () => useQualityLevel(currentQuality);

export const getRenderQuality = () => currentQuality(useQualityLevel.getState());

/**
 * Settings for drei's PerformanceMonitor. It steps down when more than three quarters of ten
 * half-second samples are under 30 FPS. A freeze, however long, is a single slow sample, and a
 * display capped at 30 Hz is not slow.
 */
export const slowFrameMonitor = {
  ms: 500,
  iterations: 10,
  threshold: 0.75,
  bounds: () => [30, Infinity],
  onDecline: () =>
    useQualityLevel.setState(({ level }) => ({ level: Math.min(level + 1, LEVELS.length - 1) })),
} satisfies PerformanceMonitorProps;
