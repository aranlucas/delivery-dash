import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { close, connect, rejoin } from "@/client/net.ts";
import { useGameStore } from "@/client/store.ts";
import { joinSchema } from "@/shared/wire-schema.ts";

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readonly readyState = FakeSocket.OPEN;
  readonly sent: string[] = [];

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.dispatchEvent(new Event("close"));
  }
}

afterEach(() => {
  close();
  useGameStore.getState().reset();
  vi.unstubAllGlobals();
});

function reconnect(invite?: boolean) {
  const sockets: FakeSocket[] = [];
  vi.stubGlobal("location", new URL("https://race.test"));
  vi.stubGlobal(
    "WebSocket",
    class extends FakeSocket {
      constructor() {
        super();
        sockets.push(this);
      }
    },
  );

  connect("ABCD", "Ana", { mode: "delivery", invite });
  const [first] = sockets;
  first.dispatchEvent(new Event("open"));
  first.dispatchEvent(
    new MessageEvent("message", {
      data: JSON.stringify({
        t: "welcome",
        mode: "rush",
        phase: "lobby",
        id: "driver",
        seed: 1,
        players: [],
      }),
    }),
  );
  first.close();
  rejoin();
  const second = sockets[1];
  second.dispatchEvent(new Event("open"));
  assert.equal(second.sent.length, 1);

  return joinSchema.parse(JSON.parse(second.sent[0]));
}

test("an invite reconnect still requires an existing room", () => {
  assert.equal(reconnect(true).invite, true);
});

test("a code reconnect can recreate the room in its server-confirmed mode", () => {
  assert.deepEqual(reconnect(), { t: "join", name: "Ana", mode: "rush" });
});
