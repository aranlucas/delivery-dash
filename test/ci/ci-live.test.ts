import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const script = fileURLToPath(new URL("../../scripts/ci-live.mjs", import.meta.url));

test.each([
  { args: [], failed: "none", exitCode: 0, ran: ["protocol", "browser"] },
  { args: [], failed: "protocol", exitCode: 7, ran: ["protocol", "browser"] },
  { args: [], failed: "browser", exitCode: 7, ran: ["protocol", "browser"] },
  { args: ["protocol"], failed: "protocol", exitCode: 7, ran: ["protocol"] },
  { args: ["browser", "--shard=1/5"], failed: "browser", exitCode: 7, ran: ["browser"] },
])("the preview command with $args runs $ran and propagates $failed failure", (scenario) => {
  const { args, failed, exitCode, ran } = scenario;
  const root = mkdtempSync(join(tmpdir(), "delivery-ci-live-"));

  try {
    mkdirSync(join(root, "dist"));
    mkdirSync(join(root, "bin"));
    writeFileSync(join(root, "dist/index.html"), "<!doctype html><p>Production fixture</p>");
    writeFileSync(
      join(root, "bin/pnpm"),
      `#!/usr/bin/env node
const suite = process.argv[2] === "test:integration" ? "protocol" : "browser";
const response = await fetch(process.env.TEST_GAME_URL);
if (!response.ok || !(await response.text()).includes("Production fixture")) process.exit(2);
console.log(suite + " reached the production fixture");
process.exitCode = process.env.FAILED_SUITE === suite ? 7 : 0;
`,
      { mode: 0o755 },
    );

    const result = spawnSync(process.execPath, [script, ...args], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(root, "bin")}${delimiter}${process.env.PATH ?? ""}`,
        FAILED_SUITE: failed,
      },
      timeout: 4_000,
    });

    const reached = result.stdout.matchAll(/(\w+) reached the production fixture/g);
    expect([...reached].map(([, suite]) => suite).toSorted()).toEqual(ran.toSorted());
    expect(result.status).toBe(exitCode);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
