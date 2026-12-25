# Delivery race

Players share a room and race to finish three deliveries. This is the default mode.

## Sub-features

- Create a room and share an invite link
- Lobby, ready check and countdown
- Driving, with the other cars on the map
- Scoring and winning
- Leaving in the middle of a race

## How to get to it (user POV)

Type a name, press **START A NEW RACE** and share **COPY INVITE LINK**. The race starts when everyone presses **READY TO RACE**. Drive with WASD.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md).

1. Ana opens a room. A guest opens the invite in a separate browser context. The guest's lobby lists `Ana` and `Driver`, both `WAITING`.

   ```sh
   host 'Delivery Race'; quiet tab-new "$URL/?room=$CODE" --isolated-context=guest; see 'Ana'
   ```

2. The bot joins and gets ready, then both people do. The race starts for all three.

   ```sh
   node "$COPY/bot.mjs" $URL $CODE > "$EVIDENCE/bot.log" & BOT=$!
   see 'Bo'; tap 'READY TO RACE'; quiet tab-select 0; tap 'READY TO RACE'; see 'KM/H'
   ```

3. Ana drives. `now` shows 20 km/h or more and another distance than `from`.

   ```sh
   drive; quiet screenshot --filename=race.png
   ```

4. Wait for the bot's first delivery. Ana's race panel puts `Bo 1/3` first. The bot's log shows one pickup (`dropoff 0`) and then one delivery (`pickup 1`).

   ```sh
   see '1/3' 60; cat "$EVIDENCE/bot.log"
   ```

5. The guest opens the map. In `map.png` a green dot, Bo, is well away from the guest's yellow arrow.

   ```sh
   quiet tab-select 1; tap 'Expand map'; quiet screenshot --filename=map.png
   ```

6. The guest leaves. `Driver` goes from Ana's panel.

   ```sh
   quiet tab-close 1; quiet run-code "async page => { await page.locator('.race-panel').getByText('Driver').waitFor({ state: 'detached' }) }"; hud
   ```

7. Let the bot finish. Ana sees `RACE COMPLETE!` with `Bo` first, then the lobby comes back for the next round. The log ends with `finished ["Bo","Ana"]`.

   ```sh
   see 'RACE COMPLETE' 90; quiet screenshot --filename=result.png; see 'COPY INVITE LINK' 20; kill $BOT; tail -2 "$EVIDENCE/bot.log"
   pw console error
   ```

## Gotchas

- The bot reports positions on the socket. It does not drive a car on a screen, so it passes through buildings.
