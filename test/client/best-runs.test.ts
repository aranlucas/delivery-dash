import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import { CHECKPOINT_COUNT } from "@/shared/game-modes.ts";

const KEY = "delivery-dash:best-runs";

const saved = new Map<string, string>();

const storage = {
  getItem: (name: string) => saved.get(name) ?? null,
  setItem: (name: string, value: string) => void saved.set(name, value),
  removeItem: (name: string) => void saved.delete(name),
};

beforeEach(() => {
  saved.clear();
  vi.stubGlobal("localStorage", storage);
});

/** A fresh page: nothing in memory, only what storage holds. */
async function open() {
  vi.resetModules();
  const module = await import("@/client/best-runs.ts");
  const runs = () => module.useBestRuns.getState().runs;

  return {
    ...module,
    state: () => module.useBestRuns.getState(),
    best: (course: string) => {
      const run = module.bestFor(runs(), course);

      return run && module.finishTime(run);
    },
  };
}

/** A complete run with evenly spaced gates. */
const run = (course: string, timeMs: number) => ({
  course,
  splits: Array.from({ length: CHECKPOINT_COUNT }, (_, i) =>
    Math.round((timeMs * (i + 1)) / CHECKPOINT_COUNT),
  ),
  path: [0, 80, 0, 0, 100, 80, 0, 0],
});

test("only a faster run on the same course replaces the best, and it survives a reload", async () => {
  const page = await open();
  assert.deepEqual(page.finishRun(run("a", 90_000)), {
    timeMs: 90_000,
    previousMs: undefined,
    record: true,
  });
  assert.deepEqual(page.finishRun(run("a", 90_420)), {
    timeMs: 90_420,
    previousMs: 90_000,
    record: false,
  });
  assert.equal(page.finishRun(run("a", 90_000)).record, false, "a tie is not a record");
  assert.equal(page.finishRun(run("b", 95_000)).record, true, "another course has its own best");
  assert.deepEqual(page.finishRun(run("a", 88_900)), {
    timeMs: 88_900,
    previousMs: 90_000,
    record: true,
  });

  const reloaded = await open();
  assert.equal(reloaded.best("a"), 88_900);
  assert.equal(reloaded.best("b"), 95_000);
  assert.equal(reloaded.best("c"), undefined);
});

test("a slower run cannot replace a best that another tab just saved", async () => {
  const first = await open();
  const second = await open();
  second.finishRun(run("a", 80_000));
  assert.equal(first.finishRun(run("a", 85_000)).record, false);
  assert.equal((await open()).best("a"), 80_000);
});

test("ghost and clear buttons keep runs that another tab saved", async () => {
  const first = await open();
  const second = await open();
  first.finishRun(run("a", 90_000));
  second.finishRun(run("b", 80_000));
  first.state().toggleGhost();
  assert.equal(first.state().ghostOn, false);

  const reloaded = await open();
  assert.equal(reloaded.best("b"), 80_000);
  assert.equal(reloaded.state().ghostOn, false);

  second.finishRun(run("c", 70_000));
  first.state().clearBest("a");
  assert.equal((await open()).best("a"), undefined);
  assert.equal((await open()).best("c"), 70_000);
});

test("old courses are dropped so the save stays small", async () => {
  const page = await open();

  for (const course of ["a", "b", "c", "d"]) {
    page.finishRun(run(course, 90_000));
  }

  const reloaded = await open();
  assert.equal(reloaded.best("a"), undefined);
  assert.equal(reloaded.best("d"), 90_000);
});

test("turning the ghost off and clearing a best both persist", async () => {
  const page = await open();
  page.finishRun(run("a", 90_000));
  page.finishRun(run("b", 91_000));
  page.state().toggleGhost();
  page.state().clearBest("a");

  const reloaded = await open();
  assert.equal(reloaded.state().ghostOn, false);
  assert.equal(reloaded.best("a"), undefined);
  assert.equal(reloaded.best("b"), 91_000);
});

const good = run("a", 90_000);

const file = (runs: unknown[], version = 1) =>
  JSON.stringify({ state: { ghostOn: true, runs }, version });

for (const [name, text] of [
  ["truncated JSON", file([good]).slice(0, -9)],
  ["an unrelated value", "null"],
  ["an older format", file([good], 0)],
  ["a newer format", file([good], 2)],
  ["a missing gate", file([{ ...good, splits: good.splits.slice(1) }])],
  ["gates out of order", file([{ ...good, splits: good.splits.toReversed() }])],
  ["half a sample", file([{ ...good, path: good.path.slice(1) }])],
  ["text in the path", file([{ ...good, path: ["0", 80, 0, 0] }])],
]) {
  test(`${name} in storage is ignored and replaced by the next best`, async () => {
    saved.set(KEY, text);
    const page = await open();
    assert.equal(page.best("a"), undefined);
    assert.equal(page.finishRun(run("a", 99_000)).record, true);
    assert.equal((await open()).best("a"), 99_000);
  });
}

const refuse = () => {
  throw new Error("QuotaExceededError");
};

for (const [name, broken] of [
  ["blocked", { getItem: refuse, setItem: refuse, removeItem: refuse }],
  ["full", { ...storage, setItem: refuse }],
  ["missing", undefined],
] as const) {
  test(`the best lasts for the session when storage is ${name}`, async () => {
    vi.stubGlobal("localStorage", broken);
    const page = await open();
    page.finishRun(run("a", 90_000));
    assert.equal(page.finishRun(run("a", 91_000)).record, false);
    assert.equal(page.best("a"), 90_000);
  });
}

test("times and splits read as race clocks, including across a rounded minute", async () => {
  const { formatRaceTime, formatSplit } = await open();
  assert.equal(formatRaceTime(83_456), "1:23.46");
  assert.equal(formatRaceTime(5_004), "0:05.00");
  assert.equal(formatRaceTime(59_996), "1:00.00");
  assert.equal(formatSplit(420), "+0.42");
  assert.equal(formatSplit(-1_100), "-1.10");
  assert.equal(formatSplit(-4), "+0.00");
});
