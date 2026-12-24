---
name: verify
description: Verify Delivery Dash by driving a two-player race in a headless browser against the local Worker. Create a room, join by invite, race, drop out and rejoin. Use before shipping a change to driving, game modes, the HUD, the 3D city or the room Durable Object; skip for docs-only or test-only changes.
---

# Verify Delivery Dash

`pnpm run ci` covers the suites. This plays races against the real room Worker. No secrets are needed, and `--mode ci` keeps no room data. It does not use `pnpm dev`, which loads real settings.

Run everything from the repository root in one zsh or bash shell.

## Launch

The server runs through portless with a private proxy and a scratch home folder. Two runs can share a machine from two checkouts. Vite allows one preview per checkout.

```sh
EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}; RUN=$(mktemp -d); NAME=verify.delivery-dash
export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 CLOUDFLARE_DEV_REGISTRY_PATH=$RUN/registry
export PORTLESS_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
portless() { HOME=$RUN/home node_modules/.bin/portless "$@"; }
app() { export HOME=$RUN/home; exec node_modules/.bin/portless run --no-worktree --name $NAME node_modules/.bin/vite preview --mode ci; }
start() {
  app >> "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  URL=$(portless get $NAME --no-worktree)
  curl -sf -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-all-errors $URL/
}
mkdir -p "$EVIDENCE" "$RUN/home" && pnpm install --frozen-lockfile && HOME=$RUN/home pnpm build && start; echo "launch $?"
```

`200` and `launch 0` mean the app answers. If not, read `$EVIDENCE/app.log` and stop.

## Helpers

```sh
HOME=$RUN/home npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27
pw() { (cd "$EVIDENCE" && HOME=$RUN/home "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
quiet() { local out; out=$(pw --raw "$@") || { echo "FAILED: $*"; echo "$out"; return 1; }; }
tap() { quiet click "getByRole('button', { name: '$1' })"; }
hud() { pw --raw eval '() => document.querySelector("#root").innerText.replace(/\s+/g, " ").slice(0, 200)'; }
see() { quiet run-code "async page => { await page.getByText('$1').first().waitFor({ timeout: ${2:-20}000 }) }" && hud; }
host() { quiet goto $URL/; quiet fill "getByLabel('DRIVER NAME')" Ana; quiet click "getByText('$1', { exact: true })"; tap "${2:-START A NEW RACE}"; see 'COPY INVITE LINK'; CODE=$(pw --raw eval '() => document.querySelector(".room-code strong").textContent' | tr -d '"'); }
drive() { pw --raw run-code "async page => { const read = async () => [parseInt(await page.locator('.speed-dial strong').innerText()), parseInt(await page.locator('.destination-banner b').innerText())]; const from = await read(); await page.keyboard.down('w'); let now = from; for (let i = 0; i < 100 && (now[0] < 20 || Math.abs(now[1] - from[1]) < 10); i++) { await page.waitForTimeout(100); now = await read(); } await page.keyboard.up('w'); return { from, now }; }"; }
quiet open $URL/; hud
```

`hud` prints the screen's text. `host MODE` opens a room as Ana and sets `CODE`. `drive` holds **w** and prints `[km/h, metres to target]` before and during. Any `FAILED:` line is a finding.

## Doctor

```sh
portless doctor > "$EVIDENCE/portless.txt" && echo "proxy is ours"
[ "$(portless list --json | jq -r '.routes[] | "\(.hostname) \(.pid)"')" = "$NAME.localhost $APP" ] && echo "route is ours"
BUILT=.cloudflare/output/v1/workers/default/assets/index.html
[ -f $BUILT ] && [ -z "$(find src public index.html package.json pnpm-lock.yaml tsconfig*.json vite.config.ts cloudflare.config.ts -newer $BUILT)" ] && echo "build is current"
curl -sf $URL/ | cmp -s - $BUILT && echo "this checkout's build"
[ "$(curl -s -o /dev/null -w '%{http_code}' $URL/api/room/DOCS/ws)" = 426 ] && echo "room Worker answers"
```

Expect all five lines. If one is missing, do not drive this instance.

## Drive

[features/README.md](features/README.md) lists each feature and defines `bot`, a second driver. Run the files your change touches, or all four for a change to shared code, the Worker or the build.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository. Open every screenshot: a blank canvas passes every text check, so judge the road, car and city by eye.

## Clean up

```sh
pw close
kill $APP; wait $APP
portless list --json; portless proxy stop
rm -rf "${RUN:?}"
ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git status --short
```

Expect `{"routes":[]}` and `Proxy stopped.` Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the text that proves it, console errors and the evidence path. Say what was not covered: sound, frame rate, the full three-minute Rush Hour, and Cloudflare's hosted Durable Objects.
