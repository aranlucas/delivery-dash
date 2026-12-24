# Agent guide

- Verify with `pnpm run ci` (about five minutes), not `pnpm ci`, which only reinstalls dependencies. Install Chromium once with `pnpm exec e2e-web install chromium`. It skips deployment and the real-time three-minute Rush Hour wait; for that, run `TEST_GAME_URL=https://delivery-dash.localhost TEST_GAME_RUSH_TIMER=1 TEST_GAME_RECONNECT=1 pnpm test:integration` against the dev server.
- On a fresh checkout, or after changing bindings in `cloudflare.config.ts`, run `pnpm build` before standalone `pnpm typecheck` or `pnpm lint`: it generates the Worker types.
- Commit room state and phase alarms together before clients receive a transition.
- The look and feel follows [design/arcade-direction.md](design/arcade-direction.md).

## Conventions

- Before adding a script, try an existing tool's flags, declarative config, a maintained plugin, then a one-line package.json script. Put assertions in Vitest. A custom script needs a Vitest test and a first comment naming the native option it couldn't use and why; quote it in the PR.
- Before hand-writing general-purpose code, use a maintained, widely adopted, typed library, existing dependencies first. The PR says why a dependency was picked, or why a library didn't fit. Use zustand for shared client state, @react-three/fiber for rendering and frame updates, and zod for network messages.
- Before adding a test, name the behavior, a credible mistake it catches, and an independently justified expected result. Do not reproduce implementation logic in assertions or mocks. Assert observable contracts.
- Never delete or weaken a failing test just to make the suite pass.
