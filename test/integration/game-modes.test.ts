/**
 * Live mode contract test. Run the Vite worker first, then:
 *
 *   pnpm test:integration
 *
 * TEST_GAME_URL points at the Vite origin (it defaults to http://localhost:5173).
 * TEST_GAME_RUSH_TIMER=1 additionally waits for the real 180 second rush deadline.
 * TEST_GAME_RECONNECT=1 runs the optional reconnect/next-round checks.
 */
import { setTimeout as delay } from "node:timers/promises";
import { strict as assert } from "node:assert";
import { describe, it } from "vitest";
import { z } from "zod";
import { decodeServerMessage } from "#app/shared/wire-schema.ts";
import type { ServerMessage } from "#app/shared/protocol.ts";
import {
  generateCity,
  generateOrders,
  type City,
  type Order,
  type Place,
} from "#app/shared/city.ts";
import { CHECKPOINT_COUNT, RUSH_DURATION_MS, getCheckpoints } from "#app/shared/game-modes.ts";

type WireMessage = ServerMessage;

interface OutboundMessage {
  [field: string]: string | number | boolean | null;
}

type WireMode = string;

const origin = process.env.TEST_GAME_URL ?? "http://localhost:5173";

const timeoutScale = Number(process.env.TEST_GAME_TIMEOUT_SCALE ?? "1");

const timeout = (milliseconds: number) => Math.max(100, milliseconds * timeoutScale);

const roomCounter = { value: 0 };

function websocketUrl(room: string): string {
  const url = new URL(origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `/api/room/${room}/ws`;
  url.search = "";
  url.hash = "";

  return url.toString();
}

function roomCode(label: string): string {
  roomCounter.value++;

  const suffix = [roomCounter.value - 1].map(
    (value) =>
      String.fromCodePoint(65 + (Math.floor(value / 26) % 26)) +
      String.fromCodePoint(65 + (value % 26)),
  )[0];

  return `${label.slice(0, 2).toUpperCase()}${suffix}`;
}

interface MessageWaiter {
  predicate: (message: WireMessage) => boolean;
  resolve: (message: WireMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface MessageTag<T> {
  t: T;
}

class Client {
  readonly socket: WebSocket;
  private readonly inbox: WireMessage[] = [];
  private readonly waiters = new Set<MessageWaiter>();
  private failure?: Error;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const raw = String(event.data);
      let message: WireMessage;

      try {
        message = decodeServerMessage(raw);
      } catch {
        this.fail(new Error(`invalid message from worker: ${raw}`));

        return;
      }

      const waiter = [...this.waiters].find(({ predicate }) => predicate(message));

      if (waiter) {
        this.waiters.delete(waiter);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else {
        this.inbox.push(message);
      }
    });
    socket.addEventListener("error", () => this.fail(new Error("WebSocket error")));
    socket.addEventListener("close", () => this.fail(new Error("WebSocket closed")));
  }

  static async open(room: string): Promise<Client> {
    const socket = new WebSocket(websocketUrl(room));
    const client = new Client(socket);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`WebSocket open timed out for ${room}`)),
        timeout(8_000),
      );

      socket.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      socket.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          reject(new Error(`WebSocket failed to open for ${room}`));
        },
        { once: true },
      );
    });

    return client;
  }

  private fail(error: Error) {
    this.failure ??= error;

    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(this.failure);
    }

    this.waiters.clear();
  }

  send(message: OutboundMessage) {
    assert.equal(this.socket.readyState, WebSocket.OPEN, "cannot send on a closed WebSocket");
    this.socket.send(JSON.stringify(message));
  }

  waitFor(
    predicate: (message: WireMessage) => boolean,
    description: string,
    milliseconds = 10_000,
  ): Promise<WireMessage> {
    if (this.failure) {
      return Promise.reject(this.failure);
    }

    const queuedIndex = this.inbox.findIndex(predicate);

    if (queuedIndex >= 0) {
      return Promise.resolve(this.inbox.splice(queuedIndex, 1)[0]);
    }

    return new Promise<WireMessage>((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          reject(new Error(`timed out waiting for ${description}`));
        }, timeout(milliseconds)),
      };

      this.waiters.add(waiter);
    });
  }

  waitForNo(
    predicate: (message: WireMessage) => boolean,
    description: string,
    milliseconds: number,
  ) {
    if (this.failure) {
      return Promise.reject(this.failure);
    }

    if (this.inbox.some(predicate)) {
      return Promise.reject(new Error(`unexpected ${description}`));
    }

    return new Promise<void>((resolve, reject) => {
      const waiter = {
        predicate,
        resolve: () => {
          this.waiters.delete(waiter);
          reject(new Error(`unexpected ${description}`));
        },
        reject: () => {},
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          resolve();
        }, timeout(milliseconds)),
      };

      this.waiters.add(waiter);
    });
  }

  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) {
      return;
    }

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeout(1_000));
      this.socket.addEventListener(
        "close",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      this.socket.close();
    });
  }
}

function hasType<T extends WireMessage["t"]>(
  message: WireMessage,
  t: T,
): message is Extract<WireMessage, MessageTag<T>> {
  return message.t === t;
}

function numberField(message: WireMessage, key: string): number {
  const field: unknown = Object.entries(message).find(([name]) => name === key)?.[1];
  const parsed = z.number().safeParse(field);

  assert.ok(parsed.success, `${key} should be a finite number in ${message.t}`);

  return parsed.data;
}

function stringField(message: WireMessage, key: string): string {
  const field: unknown = Object.entries(message).find(([name]) => name === key)?.[1];
  const parsed = z.string().safeParse(field);

  assert.ok(parsed.success, `${key} should be a string in ${message.t}`);

  return parsed.data;
}

function messageMode(message: WireMessage): WireMode {
  return stringField(message, "mode");
}

function join(client: Client, name: string, mode?: WireMode): Promise<WireMessage> {
  const message: OutboundMessage = { t: "join", name };

  if (mode !== undefined) {
    message.mode = mode;
  }

  client.send(message);

  return client.waitFor(
    (response) => hasType(response, "welcome") || hasType(response, "error"),
    "join response",
  );
}

function assertWelcome(message: WireMessage, mode: WireMode) {
  assert.ok(message.t === "welcome");
  assert.equal(messageMode(message), mode, "room adopts the creator's requested mode");
  const seed = numberField(message, "seed");
  const id = stringField(message, "id");
  assert.ok(Array.isArray(message.players), "welcome includes the player roster");

  return { seed, id };
}

async function readyAndRace(clients: Client[]): Promise<WireMessage> {
  for (const client of clients) {
    client.send({ t: "ready", ready: true });
  }

  const countdownObservedAt = Date.now();

  const countdown = await clients[0].waitFor(
    (message) => hasType(message, "phase") && message.phase === "countdown",
    "countdown phase",
  );

  const countdownEndsAt = numberField(countdown, "countdownEndsAt");
  assert.ok(countdownEndsAt > Date.now(), "countdown deadline is in the future");

  const race = await clients[0].waitFor(
    (message) => hasType(message, "phase") && message.phase === "racing",
    "racing phase",
    8_000,
  );

  const raceStartedAt = numberField(race, "raceStartedAt");
  assert.ok(raceStartedAt >= countdownEndsAt - 800, "race starts at the countdown deadline");
  assert.ok(raceStartedAt - countdownObservedAt >= 2_000, "countdown does not end early");
  assert.ok(
    raceStartedAt - countdownObservedAt <= 5_000,
    `countdown is approximately three seconds (countdownEndsAt=${countdownEndsAt}, raceStartedAt=${raceStartedAt})`,
  );

  return race;
}

function position(client: Client, place: Place) {
  // A car's origin is 0.8m above the ground plane in the game client.
  client.send({ t: "pos", x: place.stop[0], y: 0.8, z: place.stop[1], yaw: 0, speed: 0 });
}

// Live scenarios need real travel time between reported stops.
async function drive(client: Client, from: Place["stop"], place: Place) {
  const metres = Math.hypot(place.stop[0] - from[0], place.stop[1] - from[1]);
  await delay(Math.max(300, (metres / 60) * 1000 + 100));
  position(client, place);
}

async function progressFor(
  client: Client,
  id: string,
  deliveries: number,
  checkpointIndex: number,
  milliseconds = 10_000,
) {
  const progress = await client.waitFor(
    (message) =>
      hasType(message, "progress") &&
      message.id === id &&
      message.deliveries === deliveries &&
      message.checkpointIndex === checkpointIndex,
    `progress deliveries=${deliveries} checkpointIndex=${checkpointIndex}`,
    milliseconds,
  );

  assert.ok(hasType(progress, "progress"));
  assert.equal(progress.id, id);

  return progress;
}

async function completeDelivery(
  client: Client,
  id: string,
  city: City,
  orders: Order[],
  orderIndex: number,
  expectWin = false,
) {
  const order = orders[orderIndex % orders.length];

  const from =
    orderIndex === 0
      ? city.spawns[0].pos
      : city.houses[orders[(orderIndex - 1) % orders.length].houseId].stop;

  await drive(client, from, city.restaurants[order.restaurantId]);
  await progressFor(client, id, orderIndex, 0);
  await drive(client, city.restaurants[order.restaurantId].stop, city.houses[order.houseId]);

  if (expectWin) {
    await progressFor(client, id, orderIndex + 1, 0);
    await client.waitFor((message) => hasType(message, "win"), "delivery win");
  } else {
    await progressFor(client, id, orderIndex + 1, 0);
  }
}

async function testCreatorModeAndRush(): Promise<void> {
  const room = roomCode("RU");
  const creator = await Client.open(room);
  let joiner: Client | undefined;

  try {
    joiner = await Client.open(room);
    const creatorWelcome = await join(creator, "Rush creator", "rush");
    const creatorInfo = assertWelcome(creatorWelcome, "rush");
    assert.ok(creatorWelcome.t === "welcome");
    const joinerWelcome = await join(joiner, "Free chooser", "free");
    assertWelcome(joinerWelcome, "rush");
    assert.ok(joinerWelcome.t === "welcome");
    const players = joinerWelcome.players;
    assert.ok(Array.isArray(players));
    assert.equal(players.length, 2, "joining a second player creates exactly one roster entry");
    assert.equal(new Set(players.map((player) => player.id)).size, 2, "roster ids are unique");

    // A duplicate join on an already attached socket must not create a ghost player.
    const duplicate = await join(creator, "Rush creator", "free");
    assertWelcome(duplicate, "rush");
    assert.ok(duplicate.t === "welcome");
    const rosterAfterDuplicate = Array.isArray(duplicate.players) ? duplicate.players : [];
    assert.equal(rosterAfterDuplicate.length, 2, "duplicate join does not create a ghost");

    const race = await readyAndRace([creator, joiner]);
    const raceEndsAt = numberField(race, "raceEndsAt");
    assert.ok(
      Math.abs(raceEndsAt - (numberField(race, "raceStartedAt") + RUSH_DURATION_MS)) < 2_000,
      "rush deadline is 180 seconds",
    );
    const city = generateCity(creatorInfo.seed);
    const orders = generateOrders(creatorInfo.seed);

    for (let index = 0; index < 7; index++) {
      // Protocol scenarios advance shared room state in order; parallel execution changes the test.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await completeDelivery(creator, creatorInfo.id, city, orders, index);
    }

    assert.equal(
      creator.socket.readyState,
      WebSocket.OPEN,
      "rush remains connected after more than three deliveries",
    );
    assert.ok(
      Date.now() < raceEndsAt,
      "rush remains before its deadline after seven fast deliveries",
    );

    if (process.env.TEST_GAME_RUSH_TIMER === "1") {
      const finished = await creator.waitFor(
        (message) => hasType(message, "phase") && message.phase === "finished",
        "rush deadline finish",
        185_000,
      );

      assert.ok(hasType(finished, "phase"));
      assert.equal(finished.phase, "finished");
      assert.ok(Array.isArray(finished.standings), "rush deadline publishes standings");
    }
  } finally {
    await Promise.all([creator.close(), joiner?.close()]);
  }
}

async function testDeliveryRace(): Promise<void> {
  const creator = await Client.open(roomCode("DE"));

  try {
    const welcome = await join(creator, "Delivery creator");
    const { seed, id } = assertWelcome(welcome, "delivery");
    assert.ok(welcome.t === "welcome");
    await readyAndRace([creator]);
    const city = generateCity(seed);
    const orders = generateOrders(seed);

    for (let index = 0; index < 3; index++) {
      // Protocol scenarios advance shared room state in order; parallel execution changes the test.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await completeDelivery(creator, id, city, orders, index, index === 2);
    }

    const finished = await creator.waitFor(
      (message) => hasType(message, "phase") && message.phase === "finished",
      "delivery finished phase",
    );

    assert.ok(hasType(finished, "phase"));
    assert.equal(finished.phase, "finished");

    const lobby = await creator.waitFor(
      (message) => hasType(message, "phase") && message.phase === "lobby",
      "next-round lobby reset",
      15_000,
    );

    assert.ok(hasType(lobby, "phase"));
    assert.equal(lobby.phase, "lobby");

    const roster = await creator.waitFor(
      (message) =>
        hasType(message, "roster") &&
        Array.isArray(message.players) &&
        message.players.some(
          (player) =>
            player.id === id &&
            player.ready === false &&
            player.deliveries === 0 &&
            player.orderIndex === 0 &&
            player.checkpointIndex === 0,
        ),
      "next-round reset roster",
    );

    assert.ok(hasType(roster, "roster"));

    const resetPlayer = roster.players.find((player) => player.id === id);

    assert.ok(resetPlayer, "finished player remains for the next round");
    assert.equal(resetPlayer.ready, false, "next round clears readiness");
    assert.equal(resetPlayer.deliveries, 0, "next round clears delivery score");
    assert.equal(resetPlayer.orderIndex, 0, "next round clears order progress");
    assert.equal(resetPlayer.checkpointIndex, 0, "next round clears checkpoint progress");
  } finally {
    await creator.close();
  }
}

async function testCheckpointRace(): Promise<void> {
  const creator = await Client.open(roomCode("CP"));

  try {
    const welcome = await join(creator, "Checkpoint creator", "checkpoint");
    const { seed, id } = assertWelcome(welcome, "checkpoint");
    assert.ok(welcome.t === "welcome");
    await readyAndRace([creator]);
    const checkpoints = getCheckpoints(generateCity(seed));
    assert.equal(checkpoints.length, CHECKPOINT_COUNT, "shared checkpoint route has eight targets");

    for (let index = 0; index < CHECKPOINT_COUNT; index++) {
      // oxlint-disable-next-line eslint/no-await-in-loop
      await drive(
        creator,
        index ? checkpoints[index - 1].stop : generateCity(seed).spawns[0].pos,
        checkpoints[index],
      );
      // Protocol scenarios advance shared room state in order; parallel execution changes the test.
      // oxlint-disable-next-line eslint/no-await-in-loop
      const progress = await progressFor(creator, id, 0, index + 1);
      assert.equal(progress.orderIndex, 0, "checkpoint mode does not advance delivery orders");
      assert.equal(progress.deliveries, 0, "checkpoint mode does not award delivery score");
    }

    await creator.waitFor((message) => hasType(message, "win"), "checkpoint win");
  } finally {
    await creator.close();
  }
}

async function testFreeDrive(): Promise<void> {
  const room = roomCode("FR");
  const creator = await Client.open(room);
  let lateJoiner: Client | undefined;

  try {
    const welcome = await join(creator, "Free driver", "free");
    const { seed, id } = assertWelcome(welcome, "free");
    assert.ok(welcome.t === "welcome");
    assert.equal(welcome.raceEndsAt, undefined, "free drive has no deadline");
    await readyAndRace([creator]);
    lateJoiner = await Client.open(room);
    // Free Drive permits exploration joins after the shared countdown; competitive rounds do not.
    const lateWelcome = await join(lateJoiner, "Late free driver", "free");
    assertWelcome(lateWelcome, "free");
    assert.ok(lateWelcome.t === "welcome");
    assert.equal(
      lateWelcome.phase,
      "racing",
      "late free-drive join starts directly in racing phase",
    );
    assert.equal(lateWelcome.players.length, 2, "late free-drive join appears once");
    const city = generateCity(seed);
    const orders = generateOrders(seed);

    for (let index = 0; index < 3; index++) {
      completeFreeDriveRoute(creator, city, orders[index % orders.length]);
    }

    await creator.waitForNo(
      (message) =>
        hasType(message, "progress") ||
        (hasType(message, "phase") && message.phase === "finished") ||
        hasType(message, "win"),
      "free-drive progress or finish",
      300,
    );
    assert.equal(id.length > 0, true);
    assert.equal(creator.socket.readyState, WebSocket.OPEN, "free drive remains connected");
  } finally {
    await creator.close();
    await lateJoiner?.close();
  }
}

function completeFreeDriveRoute(client: Client, city: City, order: Order) {
  position(client, city.restaurants[order.restaurantId]);
  position(client, city.houses[order.houseId]);
}

async function testInvalidMode(): Promise<void> {
  const client = await Client.open(roomCode("IV"));

  try {
    const result = await join(client, "Invalid mode", "not-a-mode");
    assert.equal(result.t, "error", "invalid mode is rejected");
    assert.match(stringField(result, "message"), /mode/i, "invalid mode error explains the field");
  } finally {
    await client.close();
  }
}

async function testReconnectAndNextRound(): Promise<void> {
  const room = roomCode("RC");
  const client = await Client.open(room);

  try {
    const welcome = await join(client, "Reconnect driver", "free");
    assertWelcome(welcome, "free");
    assert.ok(welcome.t === "welcome");
    await client.close();
    const reconnected = await Client.open(room);

    try {
      const rejoinWelcome = await join(reconnected, "Reconnect driver", "free");
      assertWelcome(rejoinWelcome, "free");
      assert.ok(rejoinWelcome.t === "welcome");
      assert.equal(
        rejoinWelcome.players.length,
        1,
        "reconnect prunes the disconnected player before rejoining",
      );
    } finally {
      await reconnected.close();
    }
  } finally {
    await client.close();
  }
}

describe("live game modes", () => {
  it("creator mode adoption, duplicate join, rush routes", testCreatorModeAndRush);
  it("delivery first-to-three race", testDeliveryRace);
  it("checkpoint sequence", testCheckpointRace);
  it("free drive", testFreeDrive);
  it("invalid mode rejection", testInvalidMode);
  it.skipIf(process.env.TEST_GAME_RECONNECT !== "1")(
    "reconnect and next-round reset",
    testReconnectAndNextRound,
  );
});
