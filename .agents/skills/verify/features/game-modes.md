# Game modes

The menu offers three more modes. The person who opens the room picks the mode for everyone.

## Sub-features

- Rush Hour: most deliveries in three minutes
- Checkpoint Sprint: eight gates in order, the same course for everyone each day
- Free Drive: no timer and no score, and others can join at any time

## How to get to it (user POV)

Choose a mode on the menu before opening the room.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md).

1. Rush Hour. The clock counts down from three minutes. After the bot's delivery, Ana's panel lists `1 Bo 1` and `2 Ana 0`.

   ```sh
   host 'Rush Hour'; node "$COPY/bot.mjs" $URL $CODE > "$EVIDENCE/rush.log" & BOT=$!
   see 'Bo'; tap 'READY TO RACE'; see 'TIME LEFT'
   quiet run-code "async page => { await page.locator('.race-panel div em', { hasText: /^1$/ }).waitFor({ timeout: 60000 }) }"; hud; kill $BOT
   ```

2. Checkpoint Sprint. The bot passes the gates one at a time and wins. The log counts `1` to `8` with no gate skipped.

   ```sh
   host 'Checkpoint Sprint'; node "$COPY/bot.mjs" $URL $CODE > "$EVIDENCE/sprint.log" & BOT=$!
   see 'Bo'; tap 'READY TO RACE'; see 'NEXT GATE'; see 'RACE COMPLETE' 100; kill $BOT; grep scored "$EVIDENCE/sprint.log"
   ```

3. Free Drive. The bot joins after the start and lands in the running session. Ana's panel lists both as `DRIVING`, and the log has no `scored` line.

   ```sh
   host 'Free Drive' 'EXPLORE THE CITY'; tap 'READY TO EXPLORE'; see 'EXPLORING'
   node "$COPY/bot.mjs" $URL $CODE > "$EVIDENCE/free.log" & BOT=$!
   see 'Bo'; kill $BOT; cat "$EVIDENCE/free.log"
   ```

## Gotchas

- In Checkpoint Sprint the course changes at midnight UTC. A best time saved in the browser belongs to one day's course.
