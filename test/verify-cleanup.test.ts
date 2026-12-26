// Runs the verify guide's Clean up section the way a fresh shell would meet it:
// without Launch's helper functions, or with ps and lsof unavailable. Cleanup
// must refuse, keep the run and leave the proxy alone instead of reporting success.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const guide = readFileSync(join(import.meta.dirname, "../.agents/skills/verify/SKILL.md"), "utf8");

const section = guide.slice(guide.indexOf("## Clean up"));

const end = section.indexOf("\n## ", 5);

const cleanup =
  /```sh\n([\s\S]*?)```/u.exec(end === -1 ? section : section.slice(0, end))?.[1] ?? "";

const shells = ["/bin/bash", "/bin/zsh"].filter((shell) => existsSync(shell));

const success = /all processes stopped|ports free/u;

let roots: string[] = [];

let processes: ChildProcess[] = [];

// A zombie has exited even though its PID still answers, so read its state.
function isAlive(pid: number) {
  const state = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });

  return state.status === 0 && state.stdout.trim() !== "" && !state.stdout.trim().startsWith("Z");
}

afterEach(() => {
  for (const child of processes) {
    child.kill("SIGKILL");
  }

  for (const root of roots) {
    const record = join(root, "app.pid");
    const pid = existsSync(record) ? Number(readFileSync(record, "utf8")) : 0;

    if (pid > 1 && isAlive(pid)) {
      process.kill(pid, "SIGKILL");
    }

    rmSync(root, { recursive: true, force: true });
  }

  processes = [];
  roots = [];
});

// Stand-ins for the proxy CLI and for missing process tools. Calls are logged, never acted on.
function writeBin(bin: string, calls: string) {
  const fake = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };

  fake("portless", `echo "portless $*" >> "${calls}"`);
  mkdirSync(join(bin, "missing"));
  fake("missing/ps", "exit 127");
  fake("missing/lsof", "exit 127");
}

// A waiting sh parent reaps the stand-in app, as the user's shell or launchd would.
function startApp(root: string, run: string) {
  const holder = spawn(
    "sh",
    ["-c", '(cd "$APP_DIR" && exec sleep 60) & echo $! > "$APP_PID"; wait'],
    {
      cwd: root,
      stdio: "ignore",
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        APP_DIR: run,
        APP_PID: join(root, "app.pid"),
      },
    },
  );

  processes.push(holder);
  spawnSync("sh", [
    "-c",
    'for i in $(seq 100); do [ -s "$1" ] && exit 0; sleep 0.02; done; exit 1',
    "sh",
    join(root, "app.pid"),
  ]);

  return Number(readFileSync(join(root, "app.pid"), "utf8"));
}

function stage() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "verify-cleanup-")));

  roots.push(root);

  const [repo, run, evidence, bin] = ["repo", "run", "evidence", "bin"].map((name) =>
    join(root, name),
  );

  for (const dir of [repo, join(run, "portless"), evidence, bin]) {
    mkdirSync(dir, { recursive: true });
  }

  // Hooks export GIT_DIR, so initialize the stand-in checkout without inheriting it.
  spawnSync("git", ["init", "-q", repo], { env: { NODE_ENV: "test", PATH: process.env.PATH } });
  writeBin(bin, join(root, "calls"));
  writeFileSync(join(run, ".verify-run"), `${run}\n`);
  writeFileSync(join(run, "portless", "proxy.pid"), "1\n");

  const app = startApp(root, run);
  const stamp = spawnSync("ps", ["-o", "pid=,lstart=", "-p", String(app)], { encoding: "utf8" });

  writeFileSync(join(run, "procs"), stamp.stdout);

  return { root, repo, run, evidence, bin, app, calls: join(root, "calls") };
}

function clean(
  shell: string,
  state: Readonly<ReturnType<typeof stage>>,
  vars: Readonly<Record<string, string>>,
) {
  return spawnSync(shell, ["-c", cleanup], {
    cwd: state.repo,
    encoding: "utf8",
    timeout: 30_000,
    env: {
      NODE_ENV: "test",
      HOME: state.root,
      PATH: `${state.bin}:${process.env.PATH ?? ""}`,
      ...vars,
    },
  });
}

test("the guide has a Clean up block", () => {
  expect(cleanup).toMatch(/rm -rf/u);
});

describe.each(shells)("%s", (shell) => {
  test("reports nothing as stopped when Launch never ran", () => {
    const state = stage();
    const result = clean(shell, state, {});

    expect(result.stdout).not.toMatch(success);
    expect(existsSync(state.calls)).toBe(false);
  });

  test("keeps a live run in a new shell without Launch's helpers", () => {
    const state = stage();

    const result = clean(shell, state, {
      RUN: state.run,
      EVIDENCE: state.evidence,
      APP: String(state.app),
      PORTLESS_STATE_DIR: join(state.run, "portless"),
    });

    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toMatch(success);
    expect(existsSync(state.run)).toBe(true);
    expect(isAlive(state.app)).toBe(true);
    expect(existsSync(state.calls)).toBe(false);
  });

  test("keeps a live run when ps and lsof are unavailable", () => {
    const state = stage();

    const result = clean(shell, state, {
      PATH: `${join(state.bin, "missing")}:${state.bin}:${process.env.PATH ?? ""}`,
      RUN: state.run,
      EVIDENCE: state.evidence,
      APP: String(state.app),
    });

    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toMatch(success);
    expect(existsSync(state.run)).toBe(true);
    expect(isAlive(state.app)).toBe(true);
    expect(existsSync(state.calls)).toBe(false);
  });
});
