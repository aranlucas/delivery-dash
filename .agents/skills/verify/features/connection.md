# Joining and connection

Rooms are open to anyone with the code, up to eight drivers. A player who loses the connection can rejoin.

## Sub-features

- Typed codes and invites, valid or not
- Joining a race that has started
- A full room
- Positions that no car could reach
- A dropped connection

## How to get to it (user POV)

Open an invite link, or type a four-letter **Room code** and press **JOIN**. After a lost connection press **REJOIN RACE**.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md).

1. Open an invite to a room that does not exist. The menu says `Room not found. Ask for a new invite link.`

   ```sh
   quiet goto "$URL/?room=GONE"; see 'Room not found' > /dev/null; pw --raw eval '() => document.querySelector("[role=alert]").textContent'
   ```

2. Fill a room. Seven bots join Ana, who is not ready, so the race waits. The ninth driver is told `Room is full.` and is closed with 4004.

   ```sh
   host 'Delivery Race'; BOTS=(); for N in 2 3 4 5 6 7 8; do start_bot "$CODE" 9999 "Bot$N" >> "$EVIDENCE/cheats.log" && BOTS+=("$BOT"); see "Bot$N" > /dev/null; done
   bot $CODE 60 Ninth
   ```

3. Start the race. The bots jump straight to their target, at 9,999 m/s. The server must not count that until a real car could have arrived: in the first scored line, metres divided by seconds stays under 90.

   ```sh
   tap 'READY TO RACE'; see 'KM/H' > /dev/null; for N in {1..150}; do grep -m1 scored "$EVIDENCE/cheats.log" && break; sleep 0.2; done
   ```

4. Join a race that has started. The late driver is told `Race already in progress. Try again shortly.` and is closed with 4003.

   ```sh
   bot $CODE 60 Late; for p in "${BOTS[@]}"; do stop_child "$p" || break; done
   ```

5. Stop the server. The page says `CONNECTION LOST`. Start it again and rejoin. This server keeps no rooms, so Ana lands in the lobby under the same code.

   ```sh
   stop_child "$APP" && wait "$APP"; see 'CONNECTION LOST'
   start; tap 'REJOIN RACE'; see 'COPY INVITE LINK'; echo "was $CODE"
   ```

## Gotchas

- Setting the browser offline does not close an open WebSocket. Only stopping the server tests a lost connection.
