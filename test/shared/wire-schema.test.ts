import assert from "node:assert/strict";
import { test } from "vitest";
import { decodeServerMessage } from "@/shared/wire-schema.ts";
import type { ServerMessage } from "@/shared/protocol.ts";

test("server message decoding retains the valid protocol and omitted deadlines", () => {
  const message: ServerMessage = {
    t: "welcome",
    id: "player-one",
    seed: 42,
    mode: "free",
    phase: "lobby",
    players: [],
  };

  assert.deepEqual(decodeServerMessage(JSON.stringify(message)), message);
});

test("server decoding rejects malformed nested payloads without coercion", () => {
  for (const message of [
    { t: "roster", players: [{}] },
    { t: "pos", id: "player-one", x: "1", y: 0, z: 0, yaw: 0, speed: 0 },
    { t: "phase", mode: "invalid", phase: "lobby" },
  ]) {
    assert.throws(() => decodeServerMessage(JSON.stringify(message)));
  }
});

test("phase decoding retains authoritative deadlines and final standings", () => {
  const message: ServerMessage = {
    t: "phase",
    mode: "rush",
    phase: "finished",
    countdownEndsAt: 3000,
    raceStartedAt: 3000,
    raceEndsAt: 183000,
    standings: [{ id: "driver", name: "Driver", deliveries: 4, checkpointIndex: 0 }],
  };

  assert.deepEqual(decodeServerMessage(JSON.stringify(message)), message);
});
