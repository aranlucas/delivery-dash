import { lazy, Suspense } from "react";
import { useGameStore } from "./store";
import { Menu } from "./ui/menu";

const loadGameSession = () => import("./game-session");
const GameSession = lazy(loadGameSession);

function prefetchGameSession() {
  void loadGameSession().catch(() => {
    // Prefetch is best-effort.
  });
}

function GameLoading() {
  return (
    <main className="arcade-menu">
      <output className="arcade-panel game-loading" aria-live="polite">
        <span>LOADING CITY</span>
        <strong>PREPARING THE STARTING GRID...</strong>
      </output>
    </main>
  );
}

export function App() {
  const screen = useGameStore((s) => s.screen);

  if (screen === "menu") {
    return <Menu onGameIntent={prefetchGameSession} />;
  }

  return (
    <Suspense fallback={<GameLoading />}>
      <GameSession />
    </Suspense>
  );
}
