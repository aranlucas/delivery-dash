import { lazy, Suspense } from "react";
import { sharedLoad } from "./shared-load";
import { useGameStore } from "./store";
import { Menu } from "./ui/menu";

const loadGameSession = sharedLoad(() => import("./game-session"));

const GameSession = lazy(loadGameSession);

/** Warm the game chunk on menu intent; a failure here is retried when the game mounts. */
function prefetchGameSession() {
  loadGameSession().catch(() => {
    // React.lazy retries the import when the game screen mounts.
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
