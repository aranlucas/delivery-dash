import assert from "node:assert/strict";
import { test } from "vitest";
import {
  RECOVERY_SECONDS,
  advanceDrivingTimers,
  drivingTelemetry,
  resetTelemetry,
} from "@/client/game/driving-state.ts";

test("recovery clears active driving effects without replaying audio or camera events", () => {
  const saved = { ...drivingTelemetry };

  try {
    Object.assign(drivingTelemetry, {
      boost: 12,
      drifting: true,
      driftCharge: 100,
      rushTier: 2,
      callout: "NICE DRIFT!",
      combo: 50,
      airborne: true,
      airTime: 2,
      recoverySeconds: 1,
      rewardSequence: 7,
      recoverySequence: 9,
    });
    resetTelemetry();
    assert.equal(drivingTelemetry.boost, 100);
    assert.equal(drivingTelemetry.drifting, false);
    assert.equal(drivingTelemetry.driftCharge, 0);
    assert.equal(drivingTelemetry.rushTier, 0);
    assert.equal(drivingTelemetry.callout, "");
    assert.equal(drivingTelemetry.combo, 0);
    assert.equal(drivingTelemetry.airborne, false);
    assert.equal(drivingTelemetry.airTime, 0);
    assert.equal(drivingTelemetry.recoverySeconds, 0);
    assert.equal(drivingTelemetry.rewardSequence, 7);
    assert.equal(drivingTelemetry.recoverySequence, 9);
  } finally {
    Object.assign(drivingTelemetry, saved);
  }
});

test.each([60, 10])("reset is available after 1.6 seconds at %i FPS", (fps) => {
  drivingTelemetry.recoverySeconds = RECOVERY_SECONDS;

  try {
    for (let frame = 0; frame < 1.6 * fps - 1; frame++) {
      advanceDrivingTimers(1 / fps);
    }

    assert.ok(drivingTelemetry.recoverySeconds > 0);
    advanceDrivingTimers(1 / fps);
    assert.equal(drivingTelemetry.recoverySeconds, 0);
  } finally {
    resetTelemetry();
  }
});

test("resuming after a suspended tab expires reset without simulating the gap", () => {
  drivingTelemetry.recoverySeconds = RECOVERY_SECONDS;
  drivingTelemetry.padPulse = 1;

  try {
    const step = advanceDrivingTimers(30);
    assert.equal(drivingTelemetry.recoverySeconds, 0);
    assert.equal(step, 0.05);
    assert.equal(drivingTelemetry.padPulse, 0.95);
  } finally {
    resetTelemetry();
  }
});
