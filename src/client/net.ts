import { decodeServerMessage } from "../shared/wire-schema";
import type { ClientMessage, ServerMessage } from "../shared/protocol";
import { DEFAULT_MODE, type GameMode } from "../shared/game-modes";
import { clockOffsetFor, remotePositions, useGameStore } from "./store";

let socket: WebSocket | undefined;

interface SessionData {
  code: string;
  name: string;
  mode: GameMode;
  invite?: boolean;
}

let session: SessionData | undefined;

interface ConnectOptions {
  mode?: GameMode;
  invite?: boolean;
}

export function connect(
  code: string,
  name: string,
  { mode = DEFAULT_MODE, invite }: ConnectOptions = {},
) {
  close();
  useGameStore.getState().reset();
  useGameStore.getState().set({ connecting: true, roomCode: code });
  session = { code, name, mode, invite };
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  const current = new WebSocket(`${protocol}://${location.host}/api/room/${code}/ws`);
  socket = current;
  current.addEventListener("open", () => {
    if (socket !== current) {
      return;
    }

    send({ t: "join", name, mode, invite });
  });

  current.addEventListener("message", (event) => {
    if (socket === current) {
      handle(decodeServerMessage(String(event.data)));
    }
  });

  current.addEventListener("error", () => {
    if (socket === current) {
      useGameStore.getState().set({ lastError: "Connection error. Please try again." });
    }
  });

  current.addEventListener("close", () => {
    if (socket !== current) {
      return;
    }

    const store = useGameStore.getState();

    store.set({
      connected: false,
      connecting: false,
      lastError: store.lastError ?? "Connection closed. Please try again.",
    });

    socket = undefined;
  });
}

export function close() {
  session = undefined;
  socket?.close();
  socket = undefined;
}

export function rejoin() {
  if (session) {
    connect(session.code, session.name, { mode: session.mode, invite: session.invite });
  }
}

export function send(message: ClientMessage) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function handle(message: ServerMessage) {
  const store = useGameStore.getState();

  switch (message.t) {
    case "welcome":
      // An existing room can override the mode selected on the menu.
      if (session) {
        session.mode = message.mode;
      }

      store.set({
        screen: "game",
        connected: true,
        connecting: false,
        lastError: undefined,
        mode: message.mode,
        selfId: message.id,
        seed: message.seed,
        phase: message.phase,
        players: message.players,
        clockOffset: clockOffsetFor(message.serverTime, Date.now(), store.clockOffset),
        countdownEndsAt: message.countdownEndsAt,
        raceStartedAt: message.raceStartedAt,
        raceEndsAt: message.raceEndsAt,
      });
      break;
    case "roster":
      for (const id of remotePositions.keys()) {
        if (!message.players.some((player) => player.id === id)) {
          remotePositions.delete(id);
        }
      }

      store.set({ players: message.players });
      break;
    case "phase":
      store.set({
        cameraMode: message.phase === "racing" ? store.cameraMode : "drive",
        mode: message.mode,
        phase: message.phase,
        clockOffset: clockOffsetFor(message.serverTime, Date.now(), store.clockOffset),
        countdownEndsAt: message.countdownEndsAt,
        raceStartedAt: message.raceStartedAt,
        raceEndsAt: message.raceEndsAt,
        standings: message.standings,
      });

      if (message.phase === "racing") {
        store.set({ raceClock: performance.now(), splits: [], sprintResult: undefined });
      }

      break;
    case "pos":
      remotePositions.set(message.id, { ...message, t: performance.now() });
      break;
    case "progress":
      store.set({
        players: store.players.map((p) =>
          p.id === message.id
            ? {
                ...p,
                orderIndex: message.orderIndex,
                leg: message.leg,
                deliveries: message.deliveries,
                checkpointIndex: message.checkpointIndex,
              }
            : p,
        ),
      });

      // A run counts only with every gate time, so a missing one leaves the list short.
      if (
        store.mode === "checkpoint" &&
        message.id === store.selfId &&
        message.elapsedMs !== undefined &&
        message.checkpointIndex === store.splits.length + 1
      ) {
        store.set({ splits: [...store.splits, message.elapsedMs] });
      }

      break;
    case "win":
      store.set({ phase: "finished", standings: message.standings });
      break;
    case "error":
      store.set({ lastError: message.message });
      break;
  }
}
