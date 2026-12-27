import assert from "node:assert/strict";
import { test, vi, type TestContext } from "vitest";
import { findCarRecovery, type RecoveryPose } from "@/client/game/car-recovery.ts";
import { generateCity, generateOrders } from "@/shared/city.ts";
import {
  CHECKPOINT_COUNT,
  dailyCourseSeed,
  getObjective,
  type GameMode,
} from "@/shared/game-modes.ts";
import {
  COUNTDOWN_MS,
  DELIVERIES_TO_WIN,
  FINISH_LINGER_MS,
  MAX_PLAYERS,
  TARGET_RADIUS,
  TICK_HZ,
  type ClientMessage,
} from "@/shared/protocol.ts";

import { RaceRoomCore, type RoomState, type RoomTransaction } from "@/worker/room-core.ts";
import { Socket } from "@test/worker/helpers/socket.ts";

interface PhaseObservation {
  phase: string;
  storedPhase: string;
  alarm: number | null;
}

function required<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) {
    throw new Error("Expected a populated test fixture field");
  }

  return value;
}

type RawClientMessage =
  | { t: "ready"; ready: unknown }
  | { t: "join"; name: unknown; mode?: unknown; obsoleteField?: boolean };

type Failure = "setAlarm" | "deleteAlarm" | "commit" | "put" | "deleteAll";

/** Transactional local storage mock; failed writes never escape the staged transaction. */
class Storage {
  data = new Map<string, RoomState>();
  alarmAt: number | null = null;
  failNext?: Failure;
  retryNext = false;

  fail(operation: Failure) {
    if (this.failNext === operation) {
      this.failNext = undefined;
      throw new Error(`injected ${operation} failure`);
    }
  }
  get(key: "state"): Promise<RoomState | undefined> {
    return Promise.resolve(structuredClone(this.data.get(key)));
  }
  put(key: "state", value: RoomState) {
    this.fail("put");
    this.data.set(key, structuredClone(value));

    return Promise.resolve();
  }
  setAlarm(at: number) {
    this.fail("setAlarm");
    this.alarmAt = at;

    return Promise.resolve();
  }
  deleteAlarm() {
    this.fail("deleteAlarm");
    this.alarmAt = null;

    return Promise.resolve();
  }
  deleteAll() {
    this.fail("deleteAll");
    this.data.clear();
    this.alarmAt = null;

    return Promise.resolve();
  }
  async transaction<T>(callback: (txn: RoomTransaction) => Promise<T>): Promise<T> {
    const staged = new Storage();
    staged.data = structuredClone(this.data);
    staged.alarmAt = this.alarmAt;
    staged.failNext = this.failNext;
    this.failNext = undefined;
    const result = await callback(staged);
    staged.fail("commit");

    if (this.retryNext) {
      this.retryNext = false;

      return this.transaction(callback);
    }

    this.data = staged.data;
    this.alarmAt = staged.alarmAt;

    return result;
  }
  room(): RoomState {
    const state = this.data.get("state");

    assert.ok(state);

    return structuredClone(state);
  }
}

async function setup(t: TestContext, mode: GameMode = "rush") {
  let now = 1_000_000;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  t.onTestFinished(() => clock.mockRestore());
  const storage = new Storage();
  const sockets = [new Socket(), new Socket()];

  const ctx = {
    storage,
    getWebSockets: () => sockets,
    acceptWebSocket() {
      throw new Error("The handler tests do not accept new platform sockets");
    },
  };

  let room = new RaceRoomCore(ctx);

  const send = (index: number, message: ClientMessage) =>
    room.webSocketMessage(sockets[index], JSON.stringify(message));

  const clear = () => {
    for (const socket of sockets) {
      socket.messages = [];
    }
  };

  const advance = (at: number) => {
    now = at;
  };

  const evict = () => {
    room = new RaceRoomCore(ctx);
  };

  const alarm = async () => {
    const scheduled = storage.alarmAt;

    // The runtime consumes a due alarm, but retries its delivery if the handler fails.
    if (scheduled !== null && now >= scheduled) {
      storage.alarmAt = null;
    }

    try {
      await room.alarm();
    } catch (error) {
      storage.alarmAt ??= scheduled;

      throw error;
    }
  };

  await send(0, { t: "join", name: "First", mode });
  await send(1, { t: "join", name: "Second", mode });
  clear();

  return {
    storage,
    sockets,
    send,
    clear,
    advance,
    evict,
    alarm,
    remove: (index: number) => room.webSocketClose(sockets[index]),
    raw: (index: number, message: RawClientMessage) =>
      room.webSocketMessage(sockets[index], JSON.stringify(message)),
    async start() {
      await send(0, { t: "ready", ready: true });
      await send(1, { t: "ready", ready: true });
      advance(required(storage.room().countdownEndsAt));
      await alarm();
      clear();
    },
    async score(travel = true) {
      if (travel) {
        now += 30_000;
      }

      const state = storage.room();
      const attachment = sockets[0].attachment;

      assert.ok(attachment);

      const id = attachment.playerId;

      const target = getObjective(
        mode,
        generateCity(state.seed),
        generateOrders(state.seed),
        state.players[id],
      );

      assert.ok(target);
      await send(0, { t: "pos", x: target.stop[0], z: target.stop[1], y: 0.8, yaw: 0, speed: 0 });
    },
  };
}

function phases(socket: Socket) {
  return socket.messages.filter((message) => message.t === "phase").map((message) => message.phase);
}

for (const failure of ["setAlarm", "commit"] as const) {
  test(`countdown ${failure} failure preserves lobby and retries without a false phase`, async (t) => {
    const game = await setup(t);
    await game.send(0, { t: "ready", ready: true });
    game.storage.failNext = failure;
    await assert.rejects(game.send(1, { t: "ready", ready: true }), /injected/);
    assert.equal(game.storage.room().phase, "lobby");
    assert.equal(game.storage.alarmAt, null);

    for (const socket of game.sockets) {
      assert.deepEqual(phases(socket), []);
    }

    // Same live object must still accept readiness after the failed transition.
    await game.send(1, { t: "ready", ready: true });
    assert.equal(game.storage.room().phase, "countdown");
    assert.equal(game.storage.alarmAt, 1_000_000 + COUNTDOWN_MS);

    for (const socket of game.sockets) {
      assert.deepEqual(phases(socket), ["countdown"]);
    }
  });
}

test("clients see phase changes only after the state and alarm commit, including transaction retries", async (t) => {
  const game = await setup(t);
  const observations: PhaseObservation[] = [];

  for (const socket of game.sockets) {
    socket.onSend = (message) => {
      if (message.t === "phase") {
        observations.push({
          phase: message.phase,
          storedPhase: game.storage.room().phase,
          alarm: game.storage.alarmAt,
        });
      }
    };
  }

  game.storage.retryNext = true;
  await game.send(0, { t: "ready", ready: true });
  await game.send(1, { t: "ready", ready: true });
  assert.deepEqual(
    observations,
    Array.from({ length: 2 }, () => ({
      phase: "countdown",
      storedPhase: "countdown",
      alarm: 1_000_000 + COUNTDOWN_MS,
    })),
  );
});

test("countdown survives eviction and cannot start early or lose the Rush deadline on failure", async (t) => {
  const game = await setup(t);
  await game.send(0, { t: "ready", ready: true });
  await game.send(1, { t: "ready", ready: true });
  const startsAt = required(game.storage.room().countdownEndsAt);
  game.evict();
  game.clear();
  await game.alarm();
  assert.equal(game.storage.room().phase, "countdown");
  assert.deepEqual(phases(game.sockets[0]), []);
  game.advance(startsAt);
  game.storage.failNext = "setAlarm";
  await assert.rejects(game.alarm(), /injected/);
  assert.equal(game.storage.room().phase, "countdown");
  assert.equal(game.storage.alarmAt, startsAt);
  assert.deepEqual(phases(game.sockets[0]), []);
  await game.alarm();
  assert.equal(game.storage.room().phase, "racing");
  assert.equal(game.storage.alarmAt, startsAt + 180_000, "Rush runs for three minutes");
  game.evict();
  await game.alarm();

  for (const socket of game.sockets) {
    assert.deepEqual(phases(socket), ["racing"]);
  }
});

test("Rush keeps cargo and the original deadline across two car recoveries and a room reload", async (t) => {
  const game = await setup(t);
  const seed = 99;
  await game.storage.put("state", { ...game.storage.room(), seed });
  game.evict();
  await game.start();

  const driver = game.sockets[0];
  const id = required(driver.attachment).playerId;
  const start = required(game.storage.room().raceStartedAt);
  const city = generateCity(seed);
  const [order] = generateOrders(seed);
  const [x, z] = city.restaurants[order.restaurantId].stop;
  const [dropX, dropZ] = city.houses[order.houseId].stop;

  const visit = (pose: RecoveryPose) => game.send(0, { t: "pos", ...pose, y: 0.8, speed: 0 });

  const recover = async (pose: RecoveryPose, elapsed: number) => {
    game.advance(start + elapsed);
    // Traffic occupies the current spot, forcing each reset to move the car.
    const recovered = findCarRecovery(city, pose, pose, [pose]);
    assert.ok(recovered.x !== pose.x || recovered.z !== pose.z);
    await visit(recovered);
    const state = game.storage.room();
    assert.equal(state.players[id].leg, "dropoff");
    assert.equal(state.players[id].deliveries, 0);
    assert.equal(state.raceEndsAt, start + 180_000);
    assert.equal(game.storage.alarmAt, state.raceEndsAt);

    return recovered;
  };

  const pickup = { x, z, yaw: 0 };
  game.advance(start + 30_000);
  await visit(pickup);
  const first = await recover(pickup, 32_000);
  game.evict();
  await recover(first, 34_000);

  game.advance(start + 64_000);
  const dropoff = { x: dropX, z: dropZ, yaw: 0 };
  await visit(dropoff);
  await visit(dropoff);
  assert.deepEqual(
    driver.messages
      .filter((message) => message.t === "progress")
      .map(({ leg, deliveries }) => [leg, deliveries]),
    [
      ["dropoff", 0],
      ["pickup", 1],
    ],
  );

  game.advance(start + 180_000);
  await game.alarm();
  const winner = driver.messages.find((message) => message.t === "win")?.standings[0];
  assert.equal(winner?.id, id);
  assert.equal(winner?.deliveries, 1);
});

for (const first of ["alarm", "pose"] as const) {
  test(`Rush deadline with ${first} delivered first finishes once, without a late score or early rematch`, async (t) => {
    const game = await setup(t);
    await game.start();
    const end = required(game.storage.room().raceEndsAt);
    game.advance(end);
    const pose = () => game.score(false);

    // Durable Object input gates serialize storage-backed handlers; cover both event orders.
    if (first === "alarm") {
      await game.alarm();
      await pose();
    } else {
      await pose();
      await game.alarm();
    }

    assert.equal(game.storage.room().phase, "finished");
    assert.equal(game.storage.alarmAt, end + FINISH_LINGER_MS);

    for (const socket of game.sockets) {
      assert.deepEqual(phases(socket), ["finished"]);
      assert.equal(socket.messages.filter((message) => message.t === "win").length, 1);
      assert.equal(socket.messages.filter((message) => message.t === "progress").length, 0);
    }

    game.evict();
    await game.alarm();
    assert.equal(game.storage.room().phase, "finished");
    game.advance(end + FINISH_LINGER_MS);
    await game.alarm();
    await game.alarm();
    assert.equal(game.storage.room().phase, "lobby");
    assert.equal(game.storage.alarmAt, null);

    for (const player of Object.values(game.storage.room().players)) {
      assert.equal(player.ready, false);
    }

    for (const socket of game.sockets) {
      assert.deepEqual(phases(socket), ["finished", "lobby"]);
    }
  });
}

test("failed finish scheduling leaves Rush racing and emits no winner until retry", async (t) => {
  const game = await setup(t);
  await game.start();
  const end = required(game.storage.room().raceEndsAt);
  game.advance(end);
  game.storage.failNext = "setAlarm";
  await assert.rejects(game.alarm(), /injected/);
  assert.equal(game.storage.room().phase, "racing");
  assert.equal(game.storage.alarmAt, end);

  for (const socket of game.sockets) {
    assert.deepEqual(socket.messages, []);
  }

  await game.alarm();
  assert.equal(game.storage.room().phase, "finished");
  assert.equal(game.storage.alarmAt, end + FINISH_LINGER_MS);
});

for (const mode of ["delivery", "checkpoint"] as const) {
  test(`${mode} winning score rolls back with a failed finish alarm and can be retried`, async (t) => {
    const game = await setup(t, mode);
    await game.start();
    assert.equal(game.storage.alarmAt, null);
    const steps = mode === "delivery" ? DELIVERIES_TO_WIN * 2 : CHECKPOINT_COUNT;

    for (let index = 0; index < steps - 1; index++) {
      // Each score needs the previous persisted objective before the next delivery.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await game.score();
    }

    const before = game.storage.room();
    game.clear();
    game.storage.failNext = "setAlarm";
    await assert.rejects(game.score(), /injected/);
    assert.deepEqual(game.storage.room(), before);

    for (const socket of game.sockets) {
      assert.equal(socket.messages.filter((message) => message.t !== "pos").length, 0);
    }

    await game.score();
    assert.equal(game.storage.room().phase, "finished");
    assert.equal(
      required(game.storage.room().standings)[0][
        mode === "delivery" ? "deliveries" : "checkpointIndex"
      ],
      mode === "delivery" ? DELIVERIES_TO_WIN : CHECKPOINT_COUNT,
    );
    assert.deepEqual(
      game.sockets[0].messages.map((message) => message.t),
      ["progress", "phase", "win"],
    );
  });
}

test("failed rematch alarm deletion preserves finished scores and retries after eviction", async (t) => {
  const game = await setup(t);
  await game.start();
  await game.score();
  game.advance(required(game.storage.room().raceEndsAt));
  await game.alarm();
  const finished = game.storage.room();
  game.advance(required(finished.rematchAt));
  game.clear();
  game.storage.failNext = "deleteAlarm";
  await assert.rejects(game.alarm(), /injected/);
  assert.deepEqual(game.storage.room(), finished);

  for (const socket of game.sockets) {
    assert.deepEqual(socket.messages, []);
  }

  game.evict();
  await game.alarm();
  assert.equal(game.storage.room().phase, "lobby");
  assert.equal(game.storage.alarmAt, null);

  for (const player of Object.values(game.storage.room().players)) {
    assert.equal(player.ready, false);
    assert.equal(player.deliveries, 0);
    assert.equal(player.leg, "pickup");
  }
});

test("legacy finished rooms without a stored rematch deadline still return to the lobby", async (t) => {
  const game = await setup(t);
  await game.start();
  game.advance(required(game.storage.room().raceEndsAt));
  await game.alarm();
  const legacy = game.storage.room();
  delete legacy.rematchAt;
  await game.storage.put("state", legacy);
  game.evict();
  await game.alarm();
  assert.equal(game.storage.room().phase, "lobby");
});

test("a stale alarm leaves Free Drive racing without scheduling a new deadline", async (t) => {
  const game = await setup(t, "free");
  await game.start();
  await game.alarm();
  assert.equal(game.storage.alarmAt, null);
  assert.equal(game.storage.room().phase, "racing");
  assert.deepEqual(phases(game.sockets[0]), []);
});

test("replacing a ghost room commits its lobby reset with alarm cancellation", async (t) => {
  const game = await setup(t);
  await game.start();
  const racing = game.storage.room();
  game.sockets.splice(0, game.sockets.length, new Socket());
  game.storage.failNext = "deleteAlarm";
  await assert.rejects(game.send(0, { t: "join", name: "New driver" }), /injected/);
  assert.deepEqual(game.storage.room(), racing);
  assert.equal(game.storage.alarmAt, racing.raceEndsAt);
  assert.deepEqual(game.sockets[0].messages, []);
  await game.send(0, { t: "join", name: "New driver" });
  assert.equal(game.storage.room().phase, "lobby");
  assert.equal(game.storage.alarmAt, null);
  assert.equal(Object.keys(game.storage.room().players).length, 1);
});

test("welcome messages carry the server clock for client offset correction", async (t) => {
  const game = await setup(t);
  game.sockets.push(new Socket());
  await game.send(2, { t: "join", name: "Third" });
  const welcome = game.sockets[2].messages[0];
  assert.equal(welcome.t === "welcome" && welcome.serverTime, Date.now());
});

test("phase messages carry the server clock for client offset correction", async (t) => {
  const game = await setup(t);
  await game.send(0, { t: "ready", ready: true });
  await game.send(1, { t: "ready", ready: true });
  const phase = game.sockets[0].messages.find((message) => message.t === "phase");
  assert.equal(phase?.t === "phase" && phase.serverTime, Date.now());
});

for (const phase of ["racing", "lobby"]) {
  test(`opening an abandoned ${phase} room uses the mode the joiner chose`, async (t) => {
    const game = await setup(t, "rush");

    if (phase === "racing") {
      await game.start();
    }

    const old = game.storage.room();
    game.sockets.splice(0, game.sockets.length, new Socket());
    await game.send(0, { t: "join", name: "New driver", mode: "checkpoint" });
    const room = game.storage.room();
    assert.equal(room.mode, "checkpoint");
    assert.equal(room.phase, "lobby");
    assert.equal(room.seed, dailyCourseSeed(Date.now()));
    assert.deepEqual(Object.keys(room.players), [required(game.sockets[0].attachment).playerId]);
    assert.notEqual(room.mode, old.mode);
    const welcome = game.sockets[0].messages[0];
    assert.equal(welcome.t === "welcome" && welcome.mode, "checkpoint");
  });
}

for (const ready of ["false", undefined]) {
  test(`invalid readiness ${JSON.stringify(ready)} cannot start a race`, async (t) => {
    const game = await setup(t);
    await game.send(0, { t: "ready", ready: true });
    const before = game.storage.room();
    game.clear();
    await game.raw(1, { t: "ready", ready });
    assert.deepEqual(game.storage.room(), before);
    assert.equal(game.storage.alarmAt, null);
    assert.deepEqual(game.sockets[1].messages, [{ t: "error", message: "Invalid readiness." }]);
    assert.deepEqual(game.sockets[0].messages, []);
  });
}

test("failed readiness write leaves the live roster unchanged", async (t) => {
  const game = await setup(t);
  game.storage.failNext = "put";
  await assert.rejects(game.send(0, { t: "ready", ready: true }), /injected/);
  await game.send(1, { t: "ready", ready: true });
  assert.equal(game.storage.room().phase, "lobby");
  assert.equal(
    game.storage.room().players[required(game.sockets[0].attachment).playerId].ready,
    false,
  );
});

test("join reports the name error first and accepts an omitted mode with extra fields", async (t) => {
  const game = await setup(t);

  const before = game.storage.room();
  const socket = new Socket();
  game.sockets.push(socket);
  await game.raw(2, { t: "join", name: 42, mode: null });
  await game.raw(2, { t: "join", name: "Third", mode: null });
  assert.deepEqual(socket.messages, [
    { t: "error", message: "Invalid player name." },
    { t: "error", message: "Invalid game mode." },
  ]);
  assert.equal(socket.attachment, null);
  assert.deepEqual(game.storage.room(), before);

  await game.raw(2, { t: "join", name: "Third", obsoleteField: true });
  const id = required(socket.deserializeAttachment()).playerId;
  assert.equal(game.storage.room().players[id].name, "Third");
  assert.equal(game.storage.room().mode, before.mode);
});

test("failed join write retries membership before welcome", async (t) => {
  const game = await setup(t);
  game.sockets.push(new Socket());
  game.storage.failNext = "put";
  await assert.rejects(game.send(2, { t: "join", name: "Third" }), /injected/);
  assert.equal(game.sockets[2].attachment, null);
  assert.equal(game.sockets[2].messages.length, 0);
  await game.send(2, { t: "join", name: "Third" });
  const id = required(game.sockets[2].deserializeAttachment()).playerId;
  assert.equal(game.storage.room().players[id].name, "Third");
  assert.equal(Object.keys(game.storage.room().players).length, 3);
  assert.equal(game.sockets[2].messages[0].t, "welcome");
});

test("failed removal write can retry without eviction", async (t) => {
  const game = await setup(t);
  game.storage.failNext = "put";
  await assert.rejects(game.remove(0), /injected/);
  assert.equal(game.sockets[1].messages.length, 0);
  await game.remove(0);
  assert.equal(Object.keys(game.storage.room().players).length, 1);
  assert.equal(game.sockets[1].messages[0].t, "roster");
});

test("failed last-player deletion can retry without eviction", async (t) => {
  const game = await setup(t);
  await game.remove(0);
  game.storage.failNext = "deleteAll";
  await assert.rejects(game.remove(1), /injected/);
  await game.remove(1);
  assert.equal(game.storage.data.size, 0);
  assert.equal(game.storage.alarmAt, null);
});

test("instant jumps cannot score even after eviction or repeated reports", async (t) => {
  const game = await setup(t);
  await game.start();
  await game.score(false);
  await game.score(false);
  assert.equal(game.sockets[0].messages.length, 0);
  await game.score();
  game.evict();
  await game.score(false);
  assert.equal(game.sockets[0].messages.filter((m) => m.t === "progress").length, 1);
  await game.score();
  assert.equal(game.sockets[0].messages.filter((m) => m.t === "progress").length, 2);
});

test("only new Checkpoint Sprint rooms share the daily course", async (t) => {
  const today = dailyCourseSeed(1_000_000);
  assert.equal((await setup(t, "checkpoint")).storage.room().seed, today);
  assert.notEqual((await setup(t, "delivery")).storage.room().seed, today);
});

test("a gate time is when the car crossed the edge, not when the next report arrived", async (t) => {
  const game = await setup(t, "checkpoint");
  await game.start();
  const start = Date.now();
  const { seed, players } = game.storage.room();
  const [player] = Object.values(players);
  const city = generateCity(seed);
  const gate = required(getObjective("checkpoint", city, generateOrders(seed), player)).stop;

  const report = (elapsedMs: number, metresOutside: number) => {
    game.advance(start + elapsedMs);
    const x = gate[0] - TARGET_RADIUS - metresOutside;

    return game.send(0, { t: "pos", x, z: gate[1], y: 0.8, yaw: 0, speed: 40 });
  };

  await report(30_000, 3);
  await report(30_100, -1);
  const progress = required(game.sockets[0].messages.find((message) => message.t === "progress"));
  // 3 of the 4 metres were outside the gate, so it was crossed 75 of the 100 ms in.
  assert.equal(progress.elapsedMs, 30_075);
});

test("repeated readiness skips storage and unjoined sockets receive no broadcasts", async (t) => {
  const game = await setup(t);
  const idle = new Socket();
  game.sockets.push(idle);
  const writes = vi.spyOn(game.storage, "put");
  await game.send(0, { t: "ready", ready: true });
  await game.send(0, { t: "ready", ready: true });
  assert.equal(writes.mock.calls.length, 1);
  assert.deepEqual(idle.messages, []);
});

test("position traffic has a per-socket burst limit and refills", async (t) => {
  const game = await setup(t);
  game.advance(Date.now() + 1000);
  const pose = { t: "pos", x: 0, z: 0, y: 0.8, yaw: 0, speed: 0 } as const;
  await Promise.all(Array.from({ length: TICK_HZ * 3 }, () => game.send(0, pose)));
  assert.equal(game.sockets[1].messages.length, 2 * TICK_HZ);
  await game.send(1, pose);
  assert.equal(game.sockets[0].messages.length, 1);
  game.advance(Date.now() + 1000);
  await game.send(0, pose);
  assert.equal(game.sockets[1].messages.length, 2 * TICK_HZ + 1);
});

test("upgrade capacity includes sockets without a player", () => {
  const room = new RaceRoomCore({
    storage: new Storage(),
    getWebSockets: () => Array.from({ length: MAX_PLAYERS * 2 }, () => new Socket()),
    acceptWebSocket() {
      assert.fail();
    },
  });

  assert.equal(room.fetch().status, 429);
});
