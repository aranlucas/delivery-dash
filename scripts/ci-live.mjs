// Vite preview can start a server, but its CLI cannot supervise both test runners against it.
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { createLogger, preview } from "vite";

/** @param {string[]} args @param {NodeJS.ProcessEnv} env @returns {Promise<number>} */
function run(args, env) {
  return new Promise((resolve) => {
    const child = spawn("pnpm", args, { env, stdio: "inherit" });
    child.once("error", (error) => process.stderr.write(`${error.message}\n`));
    child.once("close", (status) => resolve(status ?? 1));
  });
}

mkdirSync(".e2e/logs", { recursive: true });

const log = createWriteStream(".e2e/logs/vite.log");

/** @param {string} message */
const record = (message) => log.write(`${message}\n`);

const startup = new AbortController();

const server = await Promise.race([
  preview({
    mode: "ci",
    preview: { host: "127.0.0.1", port: 0 },
    customLogger: {
      ...createLogger(),
      info: record,
      warn: record,
      warnOnce: record,
      error: record,
    },
  }),
  setTimeout(60_000, undefined, { signal: startup.signal }).then(() => {
    throw new Error("Vite preview did not become ready within 60 seconds");
  }),
]).finally(() => startup.abort());

try {
  const url = server.resolvedUrls?.local[0];

  if (!url) {
    throw new Error("Vite preview did not bind a loopback URL");
  }

  const env = {
    ...process.env,
    TEST_GAME_URL: new URL(url).origin,
    TEST_GAME_RECONNECT: "1",
    E2E_TELEMETRY_DISABLED: "1",
  };

  const [protocol, browser] = await Promise.all([
    run(["test:integration"], env),
    run(["exec", "e2e", "run"], env),
  ]);

  process.exitCode = protocol || browser;
} finally {
  await server.close();
  log.end();
}
