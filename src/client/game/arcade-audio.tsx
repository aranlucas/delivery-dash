import { BOOST_MAX_SPEED } from "../../shared/vehicle";
import { useEffect } from "react";
import { useGameStore } from "../store";
import { drivingTelemetry, impact, ownPose } from "./driving-state";

function playRewardStinger(context: AudioContext, destination: AudioNode, tier: number) {
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = tier >= 3 ? "sawtooth" : "square";
  oscillator.frequency.setValueAtTime(210 + tier * 70, now);
  oscillator.frequency.exponentialRampToValueAtTime(430 + tier * 150, now + 0.13);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.075, now + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
  oscillator.connect(gain).connect(destination);
  oscillator.addEventListener(
    "ended",
    () => {
      oscillator.disconnect();
      gain.disconnect();
    },
    { once: true },
  );
  oscillator.start(now);
  oscillator.stop(now + 0.21);
}

function startAudio(heardReward: number) {
  const context = new AudioContext();
  const master = context.createGain();
  master.gain.value = 0.16;
  master.connect(context.destination);

  const engine = context.createOscillator();
  engine.type = "sawtooth";
  const engineGain = context.createGain();
  engineGain.gain.value = 0;
  const engineFilter = context.createBiquadFilter();
  engineFilter.type = "lowpass";
  engine.connect(engineFilter).connect(engineGain).connect(master);
  engine.start();

  const tire = context.createOscillator();
  tire.type = "triangle";
  tire.frequency.value = 420;
  const tireGain = context.createGain();
  tireGain.gain.value = 0;
  tire.connect(tireGain).connect(master);
  tire.start();

  const noise = context.createBuffer(1, Math.floor(context.sampleRate * 0.32), context.sampleRate);
  const samples = noise.getChannelData(0);

  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.random() * 2 - 1;
  }

  let heardImpact = impact.sequence;

  const timer = window.setInterval(() => {
    const now = context.currentTime;
    const speedRatio = Math.min(1, ownPose.speed / BOOST_MAX_SPEED);
    const currentPhase = useGameStore.getState().phase;
    const active = currentPhase === "racing" || currentPhase === "lobby";
    engine.frequency.setTargetAtTime(48 + speedRatio * 96, now, 0.045);
    engineFilter.frequency.setTargetAtTime(
      260 +
        speedRatio * 920 +
        (drivingTelemetry.boosting ? 420 : 0) +
        drivingTelemetry.rushTier * 160,
      now,
      0.04,
    );
    engineGain.gain.setTargetAtTime(active ? 0.055 + speedRatio * 0.085 : 0, now, 0.08);
    tire.frequency.setTargetAtTime(360 + speedRatio * 190, now, 0.035);
    tireGain.gain.setTargetAtTime(drivingTelemetry.drifting ? 0.045 : 0, now, 0.035);

    if (impact.sequence !== heardImpact && active) {
      heardImpact = impact.sequence;
      const source = context.createBufferSource();
      source.buffer = noise;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(impact.landing ? 320 : 1200 + impact.strength * 3700, now);
      filter.frequency.exponentialRampToValueAtTime(105, now + 0.16);
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(impact.strength * 1.5, now);
      envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
      source.connect(filter).connect(envelope).connect(master);
      source.start(now);
    }

    if (heardReward !== drivingTelemetry.rewardSequence) {
      heardReward = drivingTelemetry.rewardSequence;
      playRewardStinger(context, master, drivingTelemetry.rewardTier);
    }
  }, 50);

  return {
    context,
    stop() {
      window.clearInterval(timer);
      engine.stop();
      tire.stop();
      context.close().catch(() => {});
    },
  };
}

export function ArcadeAudio() {
  useEffect(() => {
    const heardReward = drivingTelemetry.rewardSequence;
    let audio: ReturnType<typeof startAudio> | undefined;

    const start = () => {
      if (!audio) {
        audio = startAudio(heardReward);
      } else if (audio.context.state === "suspended") {
        audio.context.resume().catch(() => {});
      }
    };

    window.addEventListener("pointerdown", start, { once: true });
    window.addEventListener("keydown", start, { once: true });

    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      audio?.stop();
    };
  }, []);

  return null;
}
