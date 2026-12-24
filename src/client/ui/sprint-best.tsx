import { useState } from "react";
import { dailyCourseSeed } from "../../shared/game-modes";
import { bestFor, finishTime, formatRaceTime, formatSplit, useBestRuns } from "../best-runs";
import { ownPose } from "../game/driving-state";
import { ghostPose } from "../game/ghost-path";
import { useGameStore } from "../store";

interface CourseProps {
  course: string;
}

/** Lobby card: which course this is, the best saved for it, and control over the ghost. */
export function SprintBest({ course }: CourseProps) {
  const best = useBestRuns((state) => bestFor(state.runs, course));
  const ghostOn = useBestRuns((state) => state.ghostOn);
  const toggleGhost = useBestRuns((state) => state.toggleGhost);
  const clearBest = useBestRuns((state) => state.clearBest);
  const seed = useGameStore((state) => state.seed);
  const [today] = useState(() => dailyCourseSeed(Date.now()));
  const [confirming, setConfirming] = useState(false);

  return (
    <section className="sprint-best" aria-label="Your best run">
      <span>{seed === today ? "TODAY'S COURSE" : "THIS ROOM'S COURSE"}</span>
      {best ? (
        <>
          <strong>
            <small>YOUR BEST</small> {formatRaceTime(finishTime(best))}
          </strong>
          <div>
            <button type="button" aria-pressed={ghostOn} onClick={toggleGhost}>
              GHOST {ghostOn ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              onBlur={() => setConfirming(false)}
              onClick={() => {
                if (confirming) {
                  clearBest(course);
                }

                setConfirming(!confirming);
              }}
            >
              {confirming ? "REALLY CLEAR?" : "CLEAR BEST"}
            </button>
          </div>
        </>
      ) : (
        <p>Finish a run to set your best. Its ghost races you next time.</p>
      )}
    </section>
  );
}

/** Rendered on every HUD tick, so it reads the ghost's live pose directly. */
export function SplitFlag({ course }: CourseProps) {
  const best = useBestRuns((state) => bestFor(state.runs, course));
  const splits = useGameStore((state) => state.splits);
  const gate = splits.length;
  const split = splits[gate - 1];

  if (!best && gate === 0) {
    return null;
  }

  const gap = best && gate > 0 ? split - best.splits[gate - 1] : undefined;
  const tone = gap === undefined ? "" : gap < 0 ? "is-ahead" : "is-behind";

  return (
    <section className={`split-flag ${tone}`}>
      <output key={gate} aria-live="polite">
        <small>{gate === 0 ? "YOUR BEST" : `GATE ${gate}`}</small>
        <strong>
          {gap !== undefined
            ? formatSplit(gap)
            : formatRaceTime(best && gate === 0 ? finishTime(best) : split)}
        </strong>
      </output>
      {ghostPose.active && (
        <span>
          GHOST {Math.round(Math.hypot(ghostPose.x - ownPose.x, ghostPose.z - ownPose.z))} m
        </span>
      )}
    </section>
  );
}

export function SprintResultPanel() {
  const result = useGameStore((state) => state.sprintResult);

  if (!result) {
    return <p className="sprint-result-note">Reach all the gates first to set a time.</p>;
  }

  const { timeMs, previousMs, record } = result;

  return (
    <dl className={`sprint-result ${record ? "is-record" : ""}`}>
      <div>
        <dt>YOUR TIME</dt>
        <dd>{formatRaceTime(timeMs)}</dd>
      </div>
      <div>
        <dt>{record ? "OLD BEST" : "YOUR BEST"}</dt>
        <dd>{previousMs === undefined ? "NONE" : formatRaceTime(previousMs)}</dd>
      </div>
      {previousMs !== undefined && (
        <div className={timeMs < previousMs ? "is-ahead" : "is-behind"}>
          <dt>SPLIT</dt>
          <dd>{formatSplit(timeMs - previousMs)}</dd>
        </div>
      )}
    </dl>
  );
}
