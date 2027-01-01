import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { CHECKPOINT_COUNT } from "../shared/game-modes";
import { MAX_SAMPLES, SAMPLE_FIELDS } from "./game/ghost-path";

/** Bump when the saved shape or path encoding changes. Other versions are dropped, not converted. */
const SAVE_VERSION = 1;

/** Courses change daily, so older ones only take up storage. */
const MAX_RUNS = 3;

const runSchema = z.object({
  course: z.string(),
  /** Race milliseconds at each gate; the last is the finish time. */
  splits: z
    .array(z.int().positive())
    .length(CHECKPOINT_COUNT)
    .refine((splits) => splits.every((split, i) => i === 0 || split > splits[i - 1])),
  /** See ghost-path.ts. */
  path: z
    .array(z.int())
    .min(SAMPLE_FIELDS)
    .max(MAX_SAMPLES * SAMPLE_FIELDS)
    .refine((path) => path.length % SAMPLE_FIELDS === 0),
});

const savedSchema = z.object({ ghostOn: z.boolean(), runs: z.array(runSchema) });

export type SprintResult = { timeMs: number; previousMs?: number; record: boolean };

type BestRun = z.infer<typeof runSchema>;

type Saved = z.infer<typeof savedSchema>;

type BestRuns = Saved & {
  toggleGhost: () => void;
  clearBest: (course: string) => void;
};

export const finishTime = (run: BestRun) => run.splits[CHECKPOINT_COUNT - 1];

export const bestFor = (runs: BestRun[], course: string) =>
  runs.find((run) => run.course === course);

/** Newest courses first; the faster run wins when both lists have a course. */
function mergeRuns(runs: BestRun[], others: BestRun[]) {
  const merged = runs.map((run) => {
    const other = bestFor(others, run.course);

    return other && finishTime(other) < finishTime(run) ? other : run;
  });

  return [...merged, ...others.filter((run) => !bestFor(runs, run.course))].slice(0, MAX_RUNS);
}

/** Storage can be blocked or full. The best run then lasts until the page closes. */
const attempt = <T>(action: () => T) => {
  try {
    return action();
  } catch {
    return null;
  }
};

export const useBestRuns = create<BestRuns>()(
  persist(
    (set, get) => ({
      ghostOn: true,
      runs: [],
      toggleGhost: () => {
        const ghostOn = !get().ghostOn;
        loadSaved();
        set({ ghostOn });
      },
      clearBest: (course) => {
        loadSaved();
        set((state) => ({ runs: state.runs.filter((run) => run.course !== course) }));
      },
    }),
    {
      name: "delivery-dash:best-runs",
      version: SAVE_VERSION,
      storage: createJSONStorage<Saved>(() => ({
        getItem: (name) => attempt(() => localStorage.getItem(name)),
        setItem: (name, value) => attempt(() => localStorage.setItem(name, value)),
        removeItem: (name) => attempt(() => localStorage.removeItem(name)),
      })),
      partialize: ({ ghostOn, runs }) => ({ ghostOn, runs }),
      migrate: () => ({ ghostOn: true, runs: [] }),
      merge: (stored, current) => {
        const saved = savedSchema.safeParse(stored);

        return saved.success
          ? {
              ...current,
              ghostOn: saved.data.ghostOn,
              runs: mergeRuns(current.runs, saved.data.runs),
            }
          : current;
      },
    },
  ),
);

/** Every write replaces the whole save, so first pick up runs another tab stored since. */
function loadSaved() {
  useBestRuns.persist.rehydrate().catch(() => {
    // The runs held in memory still apply.
  });
}

/** Compare a complete run with the best for its course, and keep it if it is faster. */
export function finishRun(run: BestRun): SprintResult {
  loadSaved();
  const { runs } = useBestRuns.getState();
  const previous = bestFor(runs, run.course);
  const timeMs = finishTime(run);
  const previousMs = previous && finishTime(previous);
  const record = previousMs === undefined || timeMs < previousMs;

  if (record) {
    useBestRuns.setState({ runs: mergeRuns([run], runs) });
  }

  return { timeMs, previousMs, record };
}

/** 83456 → "1:23.46" */
export function formatRaceTime(ms: number) {
  const hundredths = Math.round(ms / 10);
  const seconds = ((hundredths % 6000) / 100).toFixed(2).padStart(5, "0");

  return `${Math.floor(hundredths / 6000)}:${seconds}`;
}

/** Behind is "+0.42", ahead is "-1.10". */
export function formatSplit(ms: number) {
  const hundredths = Math.round(ms / 10);

  return `${hundredths < 0 ? "-" : "+"}${(Math.abs(hundredths) / 100).toFixed(2)}`;
}
