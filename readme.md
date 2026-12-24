# Delivery Dash

[![CI](https://github.com/aranlucas/delivery-dash/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aranlucas/delivery-dash/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/github/license/aranlucas/delivery-dash)](license)
![Three.js](https://img.shields.io/badge/Three.js-3D_world-000000?logo=threedotjs&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Durable_Objects-F38020?logo=cloudflare&logoColor=white)

**Your order is up. The harbor is your racetrack.**

Delivery Dash is a browser-based multiplayer 3D racing game for up to eight friends. Race the clock, chase the next drop-off, or leave the finish line behind and cruise the coastal city together.

![Illustrated cover art showing a coastal delivery race](docs/images/delivery-dash-cover.png)

## Game modes

| Mode              | Objective                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Delivery Race     | Be the first to complete three pickup and drop-off runs.                                                        |
| Rush Hour         | Complete the most deliveries in three minutes. Orders continue throughout the round; equal totals share a rank. |
| Checkpoint Sprint | Reach eight numbered gates in order. The first driver through the final gate wins.                              |
| Free Drive        | Explore, drift, boost, and jump without a timer or finish line. Friends can join while you drive.               |

The first driver sets the room's mode. Joining drivers use that same mode. Ready up in the lobby to start; completed races return to the lobby for a rematch after ten seconds. Use **Change mode / Leave** to return to the menu.

Choose **Copy invite link** in the lobby to share your room. Friends open the link to join as **Driver**. To choose a name, enter it and the room code on the menu instead. Links work while someone is in the room.

Drive with **WASD** or the **arrow keys**, hold **Space** to drift and release it for a charged rush, hold **Shift** to boost, and press **R** to put a stuck car back on a clear street. Checkpoint gates are cyan (the final one is yellow) and you drive through them; delivery modes use orange pickup and green drop-off markers.

The taxi has a few moves of its own:

| Move       | How                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hop        | Tap **E** to pop about 1.5 m up: clear parked cars, or leapfrog a moving one for a bonus.                                                                           |
| Lip ollie  | Hop at the top of a kicker to add your hop to the launch.                                                                                                           |
| Air tricks | In the air, tap **Space** + steer to spin, **Space** + up/down to front/backflip, or **Shift** + steer to barrel roll. A started trick always finishes a full turn. |
| Landing    | Land upright and facing your momentum for boost and a delivery rush. Touch down mid-rotation and you wipe out.                                                      |
| Slipstream | Tuck in behind traffic or a rival to refill boost, then swerve out of the wake for a slingshot.                                                                     |

The island is a 20 × 20 grid of blocks with seven landmark plazas, four stacked expressways at
11, 15, 19 and 24 m, and **Sky Jump**: two mega kickers with a raised launch allowance. **Drift
Bowl** rings its drift circuit with tangential boost strips. The minimap follows your car and pins
an off-map destination to its rim.

Press **V** or choose **City View** above the minimap to inspect the whole island. Drag to orbit,
right-drag to pan, and scroll to zoom. The camera panel includes an overhead view, your car, and
all seven landmarks; **Home** fits the island again. **Esc** or **V** returns to driving immediately.
Your car stays in place during inspection while the room's session continues.

Planned features are in the [roadmap](ROADMAP.md); the look and feel the code follows is in the [arcade direction](design/arcade-direction.md).
Asset sources, rebuild steps, and authoring contracts are in the [asset guide](assets/blender/readme.md).

### Race your best run

Finish a Checkpoint Sprint and the game keeps your time and your drive. Next time on that course, a
see-through cyan taxi replays it from the start signal. Each gate shows how far you are ahead
(`-1.10`) or behind (`+0.42`), and the finish shows your time against your best.

![A cyan ghost taxi drives ahead of the player, who is 1.02 seconds behind at gate 1](docs/images/checkpoint-ghost.gif)

![The lobby card with the saved best, and the new record screen](docs/images/checkpoint-record.jpg)

- New Checkpoint Sprint rooms use the course of the day, which changes at midnight UTC. A room that
  is already open keeps its course.
- Only you can see the ghost. You drive through it, and it gives no slipstream.
- Pressing **R** keeps the run going, and the clock keeps running.
- A run counts only if you reach all eight gates without losing the connection. When friends race,
  the first finisher ends the race, so only the winner can set a time.
- The lobby has **Ghost on/off** and **Clear best**. With the ghost off you still see your splits.
- Times and drives for your last three courses stay in this browser. Without browser storage they
  last until you close the page.

## Run locally

Requires Node.js 24–26 and the pnpm version pinned in `package.json`. Enable Corepack's pnpm shim if your system pnpm is older.

```bash
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm dev
```

Open <https://delivery-dash.localhost>. `pnpm dev` runs through [Portless](https://github.com/vercel-labs/portless) (a dev dependency); its first run may ask for `sudo` to bind port 443 and trust a local certificate.

## Verify

Run the same application checks as CI on your machine. Husky runs `pnpm run ci` before a push. Plain `pnpm ci` is a built-in that reinstalls dependencies without running checks.

```bash
pnpm exec e2e-web install chromium   # use --with-deps on fresh Linux
pnpm run ci
```

The live suites share a production preview on an available loopback port with fresh Worker
storage. Browser diagnostics appear in `.e2e/`.

```bash
pnpm build
pnpm test
pnpm lint
pnpm format:check
```

`pnpm build` generates Worker types in ignored `.cloudflare/types/index.d.ts` before
typechecking. Run it before standalone `pnpm typecheck` or `pnpm lint` on a fresh checkout,
and regenerate types after changing bindings in [`cloudflare.config.ts`](cloudflare.config.ts).
The development server also generates these types. Unit tests run in Node without a local server.

With the local server running, exercise the real room protocol and all four modes:

```bash
TEST_GAME_URL=https://delivery-dash.localhost pnpm test:integration
TEST_GAME_URL=https://delivery-dash.localhost TEST_GAME_RUSH_TIMER=1 TEST_GAME_RECONNECT=1 pnpm test:integration
```

The second command also waits for Rush Hour's real three-minute deadline and checks
reconnection and the next round. Without `TEST_GAME_URL`, the runner defaults to
`http://localhost:5173`.

Browser journeys (start a Free Drive room and open City View, join an existing room, rejoin after
a dropped connection, race the ghost of a first Checkpoint Sprint) run with the
[e2e](https://www.npmjs.com/package/e2e) runner against a server on `http://127.0.0.1:5173`:

```bash
pnpm exec vite --host 127.0.0.1 --port 5173 --strictPort
pnpm exec e2e-web install chromium   # once
pnpm exec e2e run
```

CI runs on every push to `main` and every non-draft pull request. It builds, lints, checks
formatting and types, runs unit tests and live room and reconnect checks, then runs the browser
journeys against the production preview. `pnpm test:alarm` verifies the three-minute Rush
deadline and standings in workerd with a controlled clock.

## Room authority

The server owns room membership, mode, objective progress, and race deadlines. Movement is
client-authoritative: server proximity checks do not validate driving physics. The client and
server generate the same city and orders from a shared seed: the UTC date for Checkpoint Sprint, a
random number for the other modes. The server times each gate and sends the race time to the players.

Room state and phase alarms commit together before clients receive a transition, and Durable
Object alarms and WebSocket attachments let rooms survive hibernation. [`wire-schema.ts`](src/shared/wire-schema.ts)
defines the validators and infers the message and attachment types. [`protocol.ts`](src/shared/protocol.ts)
re-exports the message types alongside shared game constants. Room behavior lives in
[`room-core.ts`](src/worker/room-core.ts).

## Deploy

```bash
pnpm deploy:dry-run
pnpm exec cf auth login
pnpm run deploy
```

Both deployment commands build and typecheck before using the production Build Output.
`deploy:dry-run` adds `--dry-run` to validate packaging without uploading. `RaceRoom`'s SQLite
storage is declared in `worker.exports` in `cloudflare.config.ts`.
