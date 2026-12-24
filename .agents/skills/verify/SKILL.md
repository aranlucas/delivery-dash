---
name: verify
description: Verify Delivery Dash by driving a two-player race in a headless browser against the local Worker. Create a room, join by invite, race, drop out and rejoin. Use before shipping a change to driving, game modes, the HUD, the 3D city or the room Durable Object; skip for docs-only or test-only changes.
---

# Verify Delivery Dash

`pnpm run ci` covers the suites. This plays a race as two drivers against the real room Worker. No secrets are needed, and `--mode ci` keeps no room data.

## Launch

```sh
OUT=$(mktemp -d); echo $OUT
pnpm install --frozen-lockfile && pnpm build
node_modules/.bin/vite preview --mode ci --host 127.0.0.1 --port 5184 --strictPort > $OUT/app.log 2>&1 & echo $! > $OUT/app.pid
curl -s -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-connrefused http://127.0.0.1:5184/
pw() { (cd $OUT && npx -y @playwright/cli@latest -s=delivery-dash "$@"); }
tap() { pw --raw click "getByRole('button', { name: '$1' })"; }
see() { pw --raw run-code "async page => { await page.getByText('$1').first().waitFor({ timeout: 20000 }) }"; pw --raw eval '() => document.querySelector("#root").innerText.replace(/\s+/g, " ").slice(0, 190)'; }
hold() { pw --raw run-code "async page => { await page.keyboard.down('$1'); await page.waitForTimeout($2); await page.keyboard.up('$1'); }"; }
pw open http://127.0.0.1:5184/
```

Ready when curl prints `200`. A new shell needs `OUT` and the functions again; the browser session survives.

## Drive

The host is tab 0. The guest is tab 1, in its own browser context.

```sh
# Host opens a room, guest joins by invite: both names in the lobby
pw --raw fill "getByLabel('DRIVER NAME')" Ana && tap 'START A NEW RACE' && see 'COPY INVITE LINK'
CODE=$(pw --raw eval '() => document.querySelector("#root").innerText.match(/LINK\s+([A-Z]{4})\s/)[1]' | tr -d '"')
pw tab-new "http://127.0.0.1:5184/?room=$CODE" --isolated-context=guest
see 'Ana'
# Both ready up. The race starts for both
tap 'READY TO RACE' && pw --raw tab-select 0 && tap 'READY TO RACE' && see 'KM/H'
# Host drives: speed rises and the distance to PICK UP changes
hold w 3000 && see 'KM/H'
pw screenshot --filename=host.png
# Guest sees the host's car as a dot on the map
pw --raw tab-select 1 && see 'KM/H' && tap 'Expand map'
pw screenshot --filename=guest.png
# Guest leaves mid-race: only Ana stays in the host's race panel
pw --raw tab-close 1 && sleep 3 && see 'KM/H'
# City View shows the whole island, then returns to the car
tap 'CITY VIEW' && see 'OVERHEAD'
pw screenshot --filename=city.png
tap 'BACK TO DRIVING' && see 'KM/H'
pw console error
```

Open the screenshots. A blank canvas passes every DOM check, so the road, car and city must be judged by eye.

Then try to break your change:

- Play the mode you touched (pick **Rush Hour**, **Checkpoint Sprint** or **Free Drive** by its text on the menu). Drive through a real objective and check that the counter moves once.
- Drop the connection mid-race: kill the server by its PID, wait for "CONNECTION LOST", run the `vite preview` and `curl` lines again, then use **REJOIN RACE**. Going offline in the browser does not close an open WebSocket.
- Join a **Free Drive** that is already running, and open `/?room=GONE`: "Room not found. Ask for a new invite link."
- Hold **w** into a building, then press **r**. The car must stop at the wall, then show "BACK ON THE ROAD" and stand on a street.
- Press **v** while holding **w**. The car must stay put in City View and must not keep driving afterwards.

## Clean up

```sh
pw close; kill $(cat $OUT/app.pid)
```

## Report

Give each step you ran, the HUD text that proves it, console errors, and the screenshot paths in `$OUT`. If the build or launch failed, quote the error from `$OUT/app.log`.
