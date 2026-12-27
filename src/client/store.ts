import type { CityZone } from "../shared/city";
import { create } from "zustand";
import type { Phase, PlayerPub, Standing } from "../shared/protocol";
import { DEFAULT_MODE, type GameMode } from "../shared/game-modes";
import type { SprintResult } from "./best-runs";

type RemotePosition = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  t: number;
};

export const remotePositions = new Map<string, RemotePosition>();

type Screen = "menu" | "game";

type CityViewFocus = "overview" | "overhead" | "car" | CityZone["id"];

type GameState = {
  screen: Screen;
  roomCode: string;
  mode: GameMode;
  cameraMode: "drive" | "city";
  cityViewFocus: CityViewFocus;
  cityViewSequence: number;
  selfId?: string;
  seed?: number;
  phase: Phase;
  players: PlayerPub[];
  /** Server clock minus local clock in ms, so server deadlines compare with serverNow(). */
  clockOffset: number;
  countdownEndsAt?: number;
  raceStartedAt?: number;
  raceEndsAt?: number;
  /** performance.now() when the start signal arrived; the ghost and its recording run on it. */
  raceClock?: number;
  /** Own Checkpoint Sprint gate times for this race, in server race milliseconds. */
  splits: number[];
  sprintResult?: SprintResult;
  standings?: Standing[];
  connected: boolean;
  connecting: boolean;
  lastError?: string;
  set: (patch: Partial<GameState>) => void;
  reset: () => void;
};

const initial: Omit<GameState, "set" | "reset"> = {
  screen: "menu",
  roomCode: "",
  mode: DEFAULT_MODE,
  cameraMode: "drive" as const,
  cityViewFocus: "overview",
  cityViewSequence: 0,
  selfId: undefined,
  seed: undefined,
  phase: "lobby",
  players: [],
  connected: false,
  connecting: false,
  clockOffset: 0,
  countdownEndsAt: undefined,
  raceStartedAt: undefined,
  raceEndsAt: undefined,
  raceClock: undefined,
  splits: [],
  sprintResult: undefined,
  standings: undefined,
  lastError: undefined,
};

export const useGameStore = create<GameState>((set) => ({
  ...initial,
  set: (patch) => set(patch),
  reset: () => {
    remotePositions.clear();
    set(initial);
  },
}));

/** Date.now() corrected to the server's clock; server deadlines are absolute server times. */
export const serverNow = () => Date.now() + useGameStore.getState().clockOffset;

export const clockOffsetFor = (
  serverTime: number | undefined,
  localNow: number,
  previous: number,
) => (serverTime === undefined ? previous : serverTime - localNow);

export const ownPlayer = (state: Pick<GameState, "selfId" | "players">) =>
  state.players.find((p) => p.id === state.selfId);

export function focusCityView(focus: CityViewFocus = "overview") {
  const state = useGameStore.getState();
  state.set({
    cameraMode: "city",
    cityViewFocus: focus,
    cityViewSequence: state.cityViewSequence + 1,
  });
}

export function returnToDriving() {
  useGameStore.getState().set({ cameraMode: "drive" });
}
