import { expect, test } from "vitest";
import { sharedLoad } from "@/client/shared-load";

test("concurrent callers share one in-flight load", async () => {
  let calls = 0;

  const load = sharedLoad(() => {
    calls += 1;

    return Promise.resolve("game");
  });

  const [first, second] = await Promise.all([load(), load()]);

  expect([first, second, calls]).toEqual(["game", "game", 1]);
});

test("a failed prefetch does not poison the next load", async () => {
  const attempts = [
    () => Promise.reject(new Error("chunk fetch failed")),
    () => Promise.resolve("game"),
  ];

  const load = sharedLoad(() => attempts.shift()?.() ?? Promise.reject(new Error("extra load")));

  await expect(load()).rejects.toThrow("chunk fetch failed");
  await expect(load()).resolves.toBe("game");
});
