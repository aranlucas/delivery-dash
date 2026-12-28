import { useMemo } from "react";
import { generateCity, generateOrders } from "../shared/city";
import { courseKey } from "../shared/game-modes";
import { ArcadeAudio } from "./game/arcade-audio";
import { DriveLab } from "./ui/drive-lab";
import { Game } from "./game/game";
import { useGameStore } from "./store";
import { Countdown, HUD, Lobby, WinnerScreen } from "./ui/overlays";
import { PerfOverlay } from "./ui/perf-overlay";
import { CityViewOverlay } from "./ui/city-view";

export default function GameSession() {
  const phase = useGameStore((state) => state.phase);
  const seed = useGameStore((state) => state.seed);

  const world = useMemo(
    () =>
      seed === undefined
        ? undefined
        : { seed, city: generateCity(seed), orders: generateOrders(seed) },
    [seed],
  );

  const course = useMemo(() => world && courseKey(world.seed, world.city), [world]);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        color: "white",
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      <ArcadeAudio />
      {world && course ? (
        <Game seed={world.seed} city={world.city} orders={world.orders} course={course} />
      ) : null}
      <Lobby course={course} />
      <HUD city={world?.city} orders={world?.orders} course={course} />
      <CityViewOverlay />
      {phase === "countdown" || phase === "racing" ? <Countdown /> : null}
      {phase === "finished" ? <WinnerScreen /> : null}
      <DriveLab />
      <PerfOverlay />
    </div>
  );
}
