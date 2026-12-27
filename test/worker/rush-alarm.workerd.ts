import assert from "node:assert/strict";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { generateCity, generateOrders, type Place } from "../../src/shared/city.ts";
import { decodeServerMessage, type ServerMessage } from "../../src/shared/wire-schema.ts";

test("the Worker entry rejects a room request that is not a WebSocket upgrade", async () => {
  const worker = exports.default;
  assert.ok(worker, "Worker exports a fetch handler");
  const response = await worker.fetch("https://game.test/api/room/UPGR/ws");
  assert.equal(response.status, 426);
});

test("Rush publishes standings when its three-minute Durable Object alarm falls due", async () => {
  const room = "TIME";
  const worker = exports.default;

  assert.ok(worker, "Worker exports a fetch handler");

  const response = await worker.fetch(`https://game.test/api/room/${room}/ws`, {
    headers: { Upgrade: "websocket" },
  });

  const socket = response.webSocket;
  assert.ok(socket, "Worker upgrades the WebSocket");
  const messages: ServerMessage[] = [];
  socket.addEventListener("message", (event) => {
    messages.push(decodeServerMessage(String(event.data)));
  });
  socket.accept();

  const stub = env.RACE_ROOM.getByName(room);

  const scheduledAlarm = () =>
    runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());

  const wallClock = Date.now;

  const visit = ({ stop: [x, z] }: Place) =>
    socket.send(JSON.stringify({ t: "pos", x, y: 0.8, z, yaw: 0, speed: 0 }));

  try {
    socket.send(JSON.stringify({ t: "join", mode: "rush", name: "Timer" }));

    const welcome = await vi.waitFor(() => {
      const joined = messages.find((message) => message.t === "welcome");
      assert.ok(joined, "driver joins the Rush room");

      return joined;
    });

    socket.send(JSON.stringify({ t: "ready", ready: true }));

    const countdown = await vi.waitFor(() => {
      const phase = messages.find(
        (message) => message.t === "phase" && message.phase === "countdown",
      );

      assert.ok(phase?.t === "phase" && phase.countdownEndsAt, "Rush announces a countdown");

      return phase.countdownEndsAt;
    });

    const clock = vi.spyOn(Date, "now").mockReturnValue(countdown);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const race = await vi.waitFor(() => {
      const phase = messages.find((message) => message.t === "phase" && message.phase === "racing");

      assert.ok(
        phase?.t === "phase" && phase.raceStartedAt && phase.raceEndsAt,
        "Rush announces its start and finish",
      );

      return { start: phase.raceStartedAt, end: phase.raceEndsAt };
    });

    expect(race.end - race.start).toBe(180_000);

    const city = generateCity(welcome.seed);
    const orders = generateOrders(welcome.seed);

    let at = race.start;
    let from = city.spawns[0].pos;

    const drive = (place: Place) => {
      const distance = Math.hypot(place.stop[0] - from[0], place.stop[1] - from[1]);
      at += Math.max(300, Math.ceil((distance / 60) * 1000));
      clock.mockReturnValue(at);
      from = place.stop;
      visit(place);
    };

    for (let index = 0; index < 7; index++) {
      const order = orders[index % orders.length];

      drive(city.restaurants[order.restaurantId]);
      // Each pose needs the previous objective to commit before the next pose.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await vi.waitFor(() =>
        expect(
          messages.some(
            (message) =>
              message.t === "progress" && message.orderIndex === index && message.leg === "dropoff",
          ),
        ).toBe(true),
      );
      drive(city.houses[order.houseId]);
      // oxlint-disable-next-line eslint/no-await-in-loop
      await vi.waitFor(() =>
        expect(
          messages.some((message) => message.t === "progress" && message.deliveries === index + 1),
        ).toBe(true),
      );
    }

    expect(await scheduledAlarm()).toBe(race.end);

    clock.mockReturnValue(race.end - 1);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await scheduledAlarm()).toBe(race.end);

    // The stored deadline above is the real game duration. Advance application time and wake it
    // through workerd's scheduler so the real alarm entry point still delivers the phase message.
    clock.mockReturnValue(race.end);
    await runInDurableObject(stub, (_instance, state) => state.storage.setAlarm(wallClock() + 50));
    await vi.waitFor(() => {
      const finished = messages.find(
        (message) => message.t === "phase" && message.phase === "finished",
      );

      assert.ok(finished?.t === "phase", "Rush finishes when the due alarm fires");
      expect(finished.standings).toEqual([
        { id: welcome.id, name: "Timer", deliveries: 7, checkpointIndex: 0 },
      ]);
    });
  } finally {
    socket.close();
    vi.restoreAllMocks();
  }
});

test("an idle upgrade expires without joining", async () => {
  const worker = exports.default;
  assert.ok(worker);

  const response = await worker.fetch("https://game.test/api/room/IDLE/ws", {
    headers: { Upgrade: "websocket" },
  });

  const socket = response.webSocket;
  assert.ok(socket);

  const closed = new Promise<number>((resolve) => {
    socket.addEventListener("close", (event) => resolve(event.code));
  });

  socket.accept();
  expect(await closed).toBe(1008);
}, 15000);
