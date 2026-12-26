# Feature map

| File | Covers |
| --- | --- |
| [delivery-race.md](delivery-race.md) | Create a room, invite a guest, race, score, win, leave |
| [game-modes.md](game-modes.md) | Rush Hour, Checkpoint Sprint and Free Drive |
| [car-and-views.md](car-and-views.md) | Walls, reset, map and City View |
| [connection.md](connection.md) | Bad invites, late joins, a full room, cheating, a dropped connection |

## Baseline preconditions

- Launch, Helpers and Doctor in [SKILL.md](../SKILL.md) have passed in this shell.
- `bot` below is defined in the same shell.
- Each file opens its own rooms with `host`, so the files run in any order.

## Second driver

`bot CODE [m/s] [name]` joins a room by invite over the real socket, gets ready and drives straight to its targets. It logs what it scores, how far it went and the server's time. Use `start_bot` for a background driver. It records the child before returning.

```sh
cat > "${COPY:?}/bot.mjs" <<'JS'
const [url, code, speed = 60, name = "Bo"] = process.argv.slice(2);
const { generateCity, generateOrders } = await import("#app/shared/city.ts");
const { getObjective } = await import("#app/shared/game-modes.ts");
const ws = new WebSocket(`${url.replace("http", "ws")}/api/room/${code}/ws`);
const send = (message) => ws.send(JSON.stringify(message));
let me, mode, city, orders, x, z, last, racing, metres = 0;
ws.onopen = () => send({ t: "join", name, invite: true });
ws.onclose = ({ code }) => { console.log(name, "closed", code); process.exit(); };
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.t === "error") console.log(name, m.message);
  if (m.t === "welcome") {
    me = m.players.find((player) => player.id === m.id); mode = m.mode; city = generateCity(m.seed); orders = generateOrders(m.seed);
    [x, z] = city.spawns[m.players.length - 1].pos; racing = m.phase === "racing"; last = Date.now(); send({ t: "ready", ready: true });
    console.log(name, "joined", mode, m.phase);
  }
  if (m.t === "phase") { racing = m.phase === "racing"; last = Date.now(); console.log(name, m.phase, JSON.stringify(m.standings?.map((s) => s.name) ?? "")); }
  if (m.t === "progress" && m.id === me.id) { Object.assign(me, m); console.log(name, "scored", m.leg, m.deliveries, m.checkpointIndex, `${Math.round(metres)} m in ${(m.elapsedMs / 1000).toFixed(1)} s`); }
};
setInterval(() => {
  const target = racing && getObjective(mode, city, orders, me)?.stop, now = Date.now();
  if (target) {
    const far = Math.hypot(target[0] - x, target[1] - z), part = Math.min(1, (speed * (now - last)) / 1000 / (far || 1));
    metres += far * part; x += (target[0] - x) * part; z += (target[1] - z) * part; send({ t: "pos", x, y: 0.8, z, yaw: 0, speed: 0 });
  }
  last = now;
}, 80);
JS
bot() { [ -n "$CHECKED" ] && node "$COPY/bot.mjs" "$URL" "$@"; }
start_bot() {
  valid_run && [ -n "$CHECKED" ] || return 1
  (cd "$COPY" && exec node bot.mjs "$URL" "$@") & BOT=$!
  remember "$BOT"
}
```

It uses the app's own city and mode code, so it needs no city map of its own.

## Proof rules

- The room Worker decides the score. Read it on the other player's screen, not only on the scorer's.
- Compare numbers before and after an action. A speed gauge on the screen does not prove that the car moved.
- Cities are random, except in Checkpoint Sprint. Do not expect exact distances or street names.
- Screenshots count only after you have opened them.
