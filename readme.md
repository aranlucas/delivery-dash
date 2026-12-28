# Dash Rush

[![CI](https://github.com/aranlucas/delivery-dash/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aranlucas/delivery-dash/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/github/license/aranlucas/delivery-dash)](license)

[Play Dash Rush](https://delivery.lucasarango.space/)

Race up to eight players through a coastal city. Deliver packages, try Rush Hour or Checkpoint Sprint, or explore in free drive. The game runs in the browser.

![Illustrated cover art showing a coastal delivery race](docs/images/delivery-dash-cover.png)

## Play

Choose a mode, then **Copy invite link** in the lobby to share your room. Drive with **WASD** or the arrow keys.

| Key       | Action                                               |
| --------- | ---------------------------------------------------- |
| **Space** | Hold to drift, release for a rush; in the air, trick |
| **Shift** | Boost; in the air with steering, barrel roll         |
| **E**     | Hop                                                  |
| **R**     | Put a stuck car back on a clear street               |
| **V**     | City View; **Esc** or **V** returns to driving       |
| **F2**    | Open the garage                                      |
| **C**     | Watch or exit the latest crash replay                |

Turn on **Reduce Motion** in your system settings to keep the horizon level and disable camera shake and speed zoom. Crash replays follow the taxi from a fixed angle. Changes take effect while you drive.

In every mode, adjust power, tire grip, springs, gravity and rebound while you drive. Select a sky or let the city cycle through daylight, sunset, night and a storm. Rain reduces grip. Weather and tuning are local to each driver. **Restore Stock** resets the controls. Hard crashes save a short slow-motion clip of your taxi and nearby traffic for the current session. Watching a replay stops your car while the race continues. **R** also replaces a lost roof sign.

Checkpoint Sprint uses a new course each day at midnight UTC and replays your best run as a ghost. Best times stay in your browser.

## Run

Requires Node.js 24–26 and the pnpm version pinned in `package.json`.

```bash
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm dev
```

Open <https://delivery-dash.localhost>, served by [Portless](https://github.com/vercel-labs/portless); its first run may ask for `sudo`.

`pnpm dev` runs through [varlock](https://varlock.dev) and reads `.env.schema`, which pulls values from the `/delivery-dash` folder of our Infisical using the Keychain login `infisical-personal-dev`. The game needs no secrets today. Without that login, run `NO_INFISICAL=true pnpm dev`.

## Check and deploy

```bash
pnpm exec e2e-web install chromium   # once; add --with-deps on fresh Linux
pnpm run ci                          # not `pnpm ci`, which only reinstalls dependencies
pnpm exec cf auth login
pnpm run deploy                      # pnpm deploy:dry-run validates without uploading
```

The server owns room membership, mode, objective progress and race deadlines. Movement is client-authoritative: server proximity checks do not validate driving physics.

Asset sources and rebuild steps are in the [asset guide](assets/blender/readme.md).
