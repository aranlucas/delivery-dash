import { replay } from "../game/drive-lab";
import { BOOST_MAX_SPEED } from "../../shared/vehicle";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DELIVERIES_TO_WIN, type PlayerPub } from "../../shared/protocol";
import {
  CHECKPOINT_COUNT,
  GAME_MODES,
  type GameMode,
  comparePlayers,
  getObjective,
} from "../../shared/game-modes";
import {
  BLOCK_SIZE,
  CITY_ZONES,
  GRID_SIZE,
  ROAD_WIDTH,
  WORLD_HALF,
  roadCenter,
  type City,
  type Order,
  type Place,
} from "../../shared/city";
import { streetRoute, streetName, avenueName } from "../game/street-route";
import { relativeBearing } from "../../shared/nav";
import { MAX_DRIFT_CHARGE } from "../game/arcade-rewards";
import { MAX_DRAFT, SLINGSHOT_MIN_DRAFT } from "../game/slipstream";
import { cameraPose, drivingTelemetry, ownPose, requestCarRecovery } from "../game/driving-state";
import { close, rejoin, send } from "../net";
import { ownPlayer, remotePositions, serverNow, useGameStore } from "../store";
import { ghostPose } from "../game/ghost-path";
import { CityViewButton } from "./city-view";
import { SplitFlag, SprintBest, SprintResultPanel } from "./sprint-best";

function leaveRoom() {
  close();
  useGameStore.getState().reset();
}

function InviteLink() {
  const room = useGameStore((state) => state.roomCode);
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const link = new URL("/?room=" + room, location.origin).href;

  function copy() {
    if (!navigator.clipboard) {
      setStatus("manual");

      return;
    }

    navigator.clipboard.writeText(link).then(
      () => setStatus("copied"),
      () => setStatus("manual"),
    );
  }

  if (status === "manual") {
    return (
      <input
        className="invite-link"
        aria-label="Invite link"
        readOnly
        value={link}
        onFocus={(event) => event.target.select()}
      />
    );
  }

  return (
    <button type="button" className="invite-link" onClick={copy} aria-live="polite">
      {status === "copied" ? "LINK COPIED" : "COPY INVITE LINK"}
    </button>
  );
}

interface LobbyProps {
  course?: string;
}

export function Lobby({ course }: LobbyProps) {
  const phase = useGameStore((state) => state.phase);
  const players = useGameStore((state) => state.players);
  const room = useGameStore((state) => state.roomCode);
  const self = useGameStore(ownPlayer);
  const connected = useGameStore((state) => state.connected);
  const error = useGameStore((state) => state.lastError);
  const mode = useGameStore((state) => state.mode);

  if (phase !== "lobby") {
    return null;
  }

  return (
    <aside className="lobby-panel arcade-panel">
      <div className="panel-kicker">{GAME_MODES[mode].name.toUpperCase()}</div>
      <div className="room-code">
        <small>ROOM</small>
        <InviteLink />
        <strong>{room}</strong>
      </div>
      <p className="lobby-mode-description">{GAME_MODES[mode].description}</p>
      {mode === "checkpoint" && course ? <SprintBest course={course} /> : null}
      <div className="lobby-roster">
        {players.map((player, index) => (
          <div className="lobby-driver" key={player.id}>
            <span className="grid-position">{String(index + 1).padStart(2, "0")}</span>
            <i style={{ background: player.color }} />
            <b>{player.name}</b>
            <em className={player.ready ? "is-ready" : ""}>{player.ready ? "READY" : "WAITING"}</em>
          </div>
        ))}
      </div>
      {/* Disconnected, the Reconnect dialog covers this panel and owns the rejoin action. */}
      <button
        type="button"
        className="arcade-button arcade-button-primary lobby-ready"
        disabled={!connected}
        onClick={() => self && send({ t: "ready", ready: !self.ready })}
      >
        {self?.ready ? "CANCEL READY" : mode === "free" ? "READY TO EXPLORE" : "READY TO RACE"}
      </button>
      <p className="lobby-hint">WASD TO DRIVE · E TO HOP · R TO RESET CAR</p>
      {error ? (
        <p className="arcade-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="leave-room" onClick={leaveRoom}>
        LEAVE ROOM
      </button>
    </aside>
  );
}

const COMPACT_SIZE = 190;

/** Metres of city the minimap shows. The island outgrew a whole-map view, so it follows the car. */
const LOCAL_SPAN = 320;

interface MinimapProps {
  city: City;
  target?: City["parks"][number];
  dropoff: boolean;
  checkpoint?: boolean;
}

interface HudProps extends LobbyProps {
  city?: City;
  orders?: Order[];
}

const EMPTY_ORDERS: Order[] = [];

function drawCityPlan(
  context: CanvasRenderingContext2D,
  city: City,
  mapX: (x: number) => number,
  mapZ: (z: number) => number,
  scale: number,
  size: number,
  expanded: boolean,
) {
  context.fillStyle = "#0b759a";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "#192334";
  context.fillRect(
    mapX(-WORLD_HALF),
    mapZ(-WORLD_HALF),
    WORLD_HALF * 2 * scale,
    WORLD_HALF * 2 * scale,
  );

  context.fillStyle = "#324054";

  for (const building of city.buildings) {
    const px = mapX(building.x);
    const pz = mapZ(building.z);

    if (px < -20 || pz < -20 || px > size + 20 || pz > size + 20) {
      continue;
    }

    context.fillRect(
      px - (building.w * scale) / 2,
      pz - (building.d * scale) / 2,
      building.w * scale,
      building.d * scale,
    );
  }

  const block = BLOCK_SIZE * scale;
  context.fillStyle = "#347653";

  for (const [x, z] of city.parks) {
    const px = mapX(x);
    const pz = mapZ(z);

    context.fillRect(px - block / 2, pz - block / 2, block, block);
  }

  context.strokeStyle = "#708091";
  context.lineWidth = Math.max(1.4, ROAD_WIDTH * scale);
  context.beginPath();

  for (let i = 0; i < GRID_SIZE; i++) {
    const cx = mapX(roadCenter(i));
    const cz = mapZ(roadCenter(i));
    context.moveTo(cx, mapZ(-WORLD_HALF));
    context.lineTo(cx, mapZ(WORLD_HALF));
    context.moveTo(mapX(-WORLD_HALF), cz);
    context.lineTo(mapX(WORLD_HALF), cz);
  }

  context.stroke();

  for (const zone of CITY_ZONES) {
    const x = mapX(zone.x);
    const z = mapZ(zone.z);
    const half = zone.half * scale;

    context.globalAlpha = 0.3;
    context.fillStyle = zone.color;
    context.fillRect(x - half, z - half, half * 2, half * 2);
    context.globalAlpha = 1;
    context.strokeStyle = zone.color;
    context.lineWidth = 1;
    context.strokeRect(x - half, z - half, half * 2, half * 2);
    context.fillStyle = zone.color;
    context.font = "bold 8px sans-serif";
    context.textAlign = "center";
    context.fillText(zone.id === "stunt" ? "JUMP" : zone.name.split(" ")[0], x, z + 3);
  }

  context.strokeStyle = "#ff9d33";
  context.lineWidth = 3;
  context.beginPath();

  for (const deck of city.decks) {
    const alongX = deck.maxX - deck.minX > deck.maxZ - deck.minZ;

    const midX = (deck.minX + deck.maxX) / 2;
    const midZ = (deck.minZ + deck.maxZ) / 2;

    const ax = mapX(alongX ? deck.minX : midX);
    const az = mapZ(alongX ? midZ : deck.minZ);
    const bx = mapX(alongX ? deck.maxX : midX);
    const bz = mapZ(alongX ? midZ : deck.maxZ);

    context.moveTo(ax, az);
    context.lineTo(bx, bz);
  }

  for (const ramp of city.ramps) {
    if (ramp.kind !== "grade") {
      continue;
    }

    const dx = (Math.sin(ramp.yaw) * ramp.length) / 2;
    const dz = (Math.cos(ramp.yaw) * ramp.length) / 2;
    context.moveTo(mapX(ramp.x - dx), mapZ(ramp.z - dz));
    context.lineTo(mapX(ramp.x + dx), mapZ(ramp.z + dz));
  }

  context.stroke();

  context.fillStyle = "#ffd400";

  for (const ramp of city.ramps) {
    if (ramp.kind !== "kicker") {
      continue;
    }

    const px = mapX(ramp.x);
    const pz = mapZ(ramp.z);
    const markerSize = ramp.launch ? 5 : 3.2;

    context.fillRect(px - markerSize / 2, pz - markerSize / 2, markerSize, markerSize);
  }

  context.fillStyle = "#54e6f2";

  for (const pad of city.boostPads) {
    const px = mapX(pad.x);
    const pz = mapZ(pad.z);

    const dx = Math.sin(pad.yaw);
    const dz = Math.cos(pad.yaw);

    context.beginPath();
    context.moveTo(px + dx * 2.7, pz + dz * 2.7);
    context.lineTo(px - dx * 1.8 + dz * 1.3, pz - dz * 1.8 - dx * 1.3);
    context.lineTo(px - dx * 1.8 - dz * 1.3, pz - dz * 1.8 + dx * 1.3);
    context.closePath();
    context.fill();
  }

  if (expanded) {
    context.font = "bold 11px sans-serif";
    context.fillStyle = "#eef5ff";
    context.textAlign = "left";

    for (let i = 0; i < GRID_SIZE; i += 3) {
      const position = mapX(roadCenter(i));
      context.fillText(streetName(i), 8, position + 4);
      context.fillText(avenueName(i), position - 5, size - 6);
    }
  }
}

/** Top-down plan around the car: expressways, jump ramps, the target, and every driver. */
function Minimap({ city, target, dropoff, checkpoint = false }: MinimapProps) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }

      if (event.key.toLowerCase() === "m") {
        setExpanded((open) => !open);
      }

      if (event.key === "Escape") {
        setExpanded(false);
      }
    };

    window.addEventListener("keydown", toggle);

    return () => window.removeEventListener("keydown", toggle);
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const players = useGameStore((state) => state.players);
  const selfId = useGameStore((state) => state.selfId);

  useEffect(() => {
    const element = canvas.current;

    if (!element) {
      // oxlint-disable-next-line unicorn/no-useless-undefined
      return undefined;
    }

    const context = element.getContext("2d");

    if (!context) {
      // oxlint-disable-next-line unicorn/no-useless-undefined
      return undefined;
    }

    const size = expanded ? 640 : COMPACT_SIZE;
    const span = expanded ? WORLD_HALF * 2 + 40 : LOCAL_SPAN;
    const route = target ? streetRoute(city, target) : undefined;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = element.height = size * ratio;
    const scale = size / span;
    let originX = 0;
    let originZ = 0;
    const mapX = (x: number) => (x - originX) * scale;
    const mapZ = (z: number) => (z - originZ) * scale;
    const colors = new Map(players.map((p) => [p.id, p.color]));

    let frame = 0;
    let previous = 0;

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);

      if (time - previous < 55) {
        return;
      }

      previous = time;
      const edge = expanded ? 0 : WORLD_HALF + 35 - span / 2;
      originX = Math.max(-edge, Math.min(edge, ownPose.x)) - span / 2;
      originZ = Math.max(-edge, Math.min(edge, ownPose.z)) - span / 2;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawCityPlan(context, city, mapX, mapZ, scale, size, expanded);

      if (target && route) {
        const path = route(ownPose.x, ownPose.z);

        if (path.length) {
          context.beginPath();
          context.moveTo(mapX(ownPose.x), mapZ(ownPose.z));

          for (const point of path) {
            context.lineTo(mapX(point[0]), mapZ(point[1]));
          }

          context.lineTo(mapX(target[0]), mapZ(target[1]));
          context.lineJoin = "round";
          context.strokeStyle = "#13232b";
          context.lineWidth = 6;
          context.stroke();
          context.strokeStyle = "#98ff27";
          context.lineWidth = 3;
          context.stroke();
        }

        const rawX = mapX(target[0]);
        const rawZ = mapZ(target[1]);
        // Off-window targets pin to the rim so the next stop is always on the map.
        const inset = 8;
        const sx = mapX(ownPose.x);
        const sz = mapZ(ownPose.z);
        const dx = rawX - sx;
        const dz = rawZ - sz;

        const limit = Math.min(
          1,
          dx === 0 ? Infinity : ((dx > 0 ? size - inset : inset) - sx) / dx,
          dz === 0 ? Infinity : ((dz > 0 ? size - inset : inset) - sz) / dz,
        );

        const tx = sx + dx * limit;
        const tz = sz + dz * limit;
        const offMap = limit < 1;

        const pulse = 5 + Math.sin(time / 220) * 2;
        context.strokeStyle = checkpoint ? "#00dcff" : dropoff ? "#65f578" : "#ff7a00";
        context.fillStyle = context.strokeStyle;
        context.lineWidth = 2.5;
        context.beginPath();
        context.arc(tx, tz, offMap ? 4 : pulse, 0, Math.PI * 2);

        if (offMap) {
          context.fill();
        } else {
          context.stroke();
        }
      }

      for (const [id, pose] of remotePositions) {
        if (id === selfId) {
          continue;
        }

        const px = mapX(pose.x);
        const pz = mapZ(pose.z);

        context.fillStyle = colors.get(id) ?? "#ffffff";
        context.beginPath();
        context.arc(px, pz, 2.8, 0, Math.PI * 2);
        context.fill();
      }

      // Your best run is a hollow ring, so it never reads as a rival.
      if (ghostPose.active) {
        context.strokeStyle = "#c9fbff";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(mapX(ghostPose.x), mapZ(ghostPose.z), 4, 0, Math.PI * 2);
        context.stroke();
      }

      // Own car as an arrow: world +z is map +y, so the heading maps straight across.
      const sx = mapX(ownPose.x);
      const sz = mapZ(ownPose.z);

      const dx = Math.sin(ownPose.yaw);
      const dz = Math.cos(ownPose.yaw);

      context.fillStyle = "#ffe100";
      context.beginPath();
      context.moveTo(sx + dx * 9, sz + dz * 9);
      context.lineTo(sx - dx * 3.5 + dz * 4, sz - dz * 3.5 - dx * 4);
      context.lineTo(sx - dx * 3.5 - dz * 4, sz - dz * 3.5 + dx * 4);
      context.closePath();
      context.lineWidth = 3;
      context.strokeStyle = "#0b1016";
      context.stroke();
      context.fill();
    };

    frame = requestAnimationFrame(draw);

    return () => cancelAnimationFrame(frame);
  }, [city, target, dropoff, checkpoint, players, selfId, expanded]);

  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={expanded ? "Close map" : "Expand map"}
      className={expanded ? "minimap expanded" : "minimap"}
      onClick={(event) => {
        setExpanded((open) => !open);
        event.currentTarget.blur();
      }}
    >
      <canvas ref={canvas} aria-hidden="true" />
      <span>{expanded ? "M · CLOSE" : "M · MAP"}</span>
    </button>
  );
}

function formatTime(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));

  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function Countdown() {
  const phase = useGameStore((state) => state.phase);
  const ends = useGameStore((state) => state.countdownEndsAt);
  const started = useGameStore((state) => state.raceStartedAt);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(serverNow()), 50);

    return () => window.clearInterval(timer);
  }, []);

  const count = Math.ceil(((ends ?? now) - now) / 1000);
  const showGo = phase === "racing" && started !== undefined && now - started < 900;

  if (phase !== "countdown" && !showGo) {
    return null;
  }

  return (
    <div className={`countdown ${showGo ? "is-go" : ""}`} aria-live="assertive">
      <span>{showGo ? "GO!" : Math.max(1, count)}</span>
    </div>
  );
}

interface MeterStyle extends React.CSSProperties {
  "--speed"?: string;
  "--boost"?: string;
  "--charge"?: string;
  "--draft"?: string;
}

interface RacePlayerProps {
  mode: GameMode;
  self: PlayerPub;
}

interface DestinationProps extends RacePlayerProps {
  target?: Place;
  children?: ReactNode;
}

interface RacePanelProps extends RacePlayerProps {
  now: number;
}

const orderLabels = {
  delivery: "ORDER",
  rush: "DELIVERED",
  checkpoint: "GATES",
  free: "FREE DRIVE",
};

const raceLabels = { delivery: "RACE", rush: "TIME LEFT", checkpoint: "SPRINT", free: "CREW" };

function OrderProgress({ mode, self }: RacePlayerProps) {
  const checkpoint = mode === "checkpoint";
  const free = mode === "free";
  const timed = mode === "rush";
  const total = checkpoint ? CHECKPOINT_COUNT : DELIVERIES_TO_WIN;
  const completed = checkpoint ? self.checkpointIndex : self.deliveries;

  return (
    <section className="order-progress hud-panel">
      <span>{orderLabels[mode]}</span>
      <strong>
        {free ? "∞" : timed ? completed : `${Math.min(total, completed + 1)} / ${total}`}
      </strong>
      {free || timed ? (
        <small className="mode-progress-hint">
          {free ? "EXPLORE · DRIFT · JUMP" : "EVERY DELIVERY COUNTS"}
        </small>
      ) : (
        <div
          className="delivery-boxes"
          aria-label={`${completed} of ${total} ${checkpoint ? "checkpoints" : "deliveries"}`}
        >
          {Array.from({ length: total }, (_, index) => (
            <i
              key={index}
              className={
                index < completed ? "is-complete" : index === completed ? "is-current" : ""
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}

function destinationLabel(mode: GameMode, self: PlayerPub) {
  if (mode === "free") {
    return "EXPLORING";
  }

  if (mode === "checkpoint") {
    return self.checkpointIndex + 1 === CHECKPOINT_COUNT ? "FINISH" : "NEXT GATE";
  }

  return self.leg === "pickup" ? "PICK UP" : "DROP OFF";
}

function DestinationBanner({ mode, self, target, children }: DestinationProps) {
  const checkpoint = mode === "checkpoint";
  const free = mode === "free";
  const distance = target ? Math.hypot(target.stop[0] - ownPose.x, target.stop[1] - ownPose.z) : 0;

  const arrowAngle = target
    ? relativeBearing(ownPose.x, ownPose.z, cameraPose.yaw, target.stop[0], target.stop[1])
    : 0;

  const district = CITY_ZONES.find(
    (zone) => Math.hypot(ownPose.x - zone.x, ownPose.z - zone.z) < 85,
  );

  return (
    <section
      className={`destination-banner ${checkpoint ? "is-checkpoint" : self.leg === "dropoff" ? "is-dropoff" : ""} ${free ? "is-exploring" : ""}`}
    >
      <div>
        {destinationLabel(mode, self)} <i />{" "}
        <strong>{free ? (district?.name ?? "CITY STREETS") : target?.name}</strong>
      </div>
      {target && (
        <>
          <b>
            {Math.round(distance)}
            <small>m</small>
          </b>
          <svg
            viewBox="0 0 100 108"
            className="destination-arrow"
            style={{ transform: `rotate(${arrowAngle}rad)` }}
            aria-hidden="true"
          >
            <path
              d="M50 4 96 62 69 58 69 103 31 103 31 58 4 62Z"
              fill="#60ff00"
              stroke="#082412"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <path d="M50 44 50 99 34 99 34 50Z" fill="#caff42" />
            <path d="M50 44 50 99 66 99 66 50Z" fill="#00b440" />
            <path d="M50 9 50 44 12 58Z" fill="#e3ff7b" />
            <path d="M50 9 88 58 50 44Z" fill="#4aff00" />
          </svg>
        </>
      )}
      {children}
    </section>
  );
}

function RacePanel({ mode, self, now }: RacePanelProps) {
  const players = useGameStore((state) => state.players);
  const raceStartedAt = useGameStore((state) => state.raceStartedAt);
  const raceEndsAt = useGameStore((state) => state.raceEndsAt);
  const checkpoint = mode === "checkpoint";
  const free = mode === "free";
  const timed = mode === "rush";
  const total = checkpoint ? CHECKPOINT_COUNT : DELIVERIES_TO_WIN;
  const elapsed = raceStartedAt ? (now - raceStartedAt) / 1000 : 0;
  const remaining = raceEndsAt ? Math.max(0, Math.ceil((raceEndsAt - now) / 1000)) : 0;

  const sortedPlayers = players.toSorted((a, b) => comparePlayers(mode, a, b));

  return (
    <section
      className={`race-panel hud-panel ${timed && remaining <= 30 ? "time-running-out" : ""}`}
    >
      <header>
        <strong>{raceLabels[mode]}</strong>
        <span aria-label={free ? "City open" : timed ? "Time remaining" : "Time elapsed"}>
          {free ? "OPEN" : formatTime(timed ? remaining : elapsed)}
        </span>
      </header>
      {sortedPlayers.slice(0, 5).map((player, index) => (
        <div className={player.id === self.id ? "is-self" : ""} key={player.id}>
          <b>
            {free
              ? "•"
              : timed
                ? sortedPlayers.findIndex((entry) => entry.deliveries === player.deliveries) + 1
                : index + 1}
          </b>
          <i style={{ background: player.color }} />
          <span>{player.name}</span>
          <em>
            {free
              ? "DRIVING"
              : timed
                ? player.deliveries
                : `${checkpoint ? player.checkpointIndex : player.deliveries}/${total}`}
          </em>
        </div>
      ))}
    </section>
  );
}

function hudClassName(hasDriftCharge: boolean) {
  const fast =
    ownPose.speed > 26 ||
    drivingTelemetry.boosting ||
    drivingTelemetry.rushTier > 0 ||
    drivingTelemetry.padPulse > 0;

  return `arcade-hud ${fast ? "is-fast" : ""} ${drivingTelemetry.padPulse > 0 ? "is-pad-boost" : ""} ${drivingTelemetry.rushTier ? `is-rushing rush-tier-${drivingTelemetry.rushTier}` : ""} ${hasDriftCharge ? "has-drift-charge" : ""}`;
}

export function HUD({ city, orders = EMPTY_ORDERS, course }: HudProps) {
  const phase = useGameStore((state) => state.phase);
  const self = useGameStore(ownPlayer);
  const connected = useGameStore((state) => state.connected);
  const mode = useGameStore((state) => state.mode);
  const [now, setNow] = useState(serverNow);
  const cameraMode = useGameStore((state) => state.cameraMode);

  useEffect(() => {
    if (phase !== "racing" || cameraMode === "city") {
      // oxlint-disable-next-line unicorn/no-useless-undefined
      return undefined;
    }

    const timer = window.setInterval(() => setNow(serverNow()), 50);

    return () => window.clearInterval(timer);
  }, [phase, cameraMode]);

  if (!connected) {
    return <Reconnect />;
  }

  if (phase !== "racing" || !city || !self) {
    return null;
  }

  if (cameraMode === "city") {
    return null;
  }

  if (replay.active) {
    return (
      <div className="replay-bars">
        <strong>{Math.round(replay.view.pose.speed * 3.6)} KM/H</strong>
      </div>
    );
  }

  const target = getObjective(mode, city, orders, self);
  const checkpoint = mode === "checkpoint";
  const speed = Math.round(ownPose.speed * 3.6);
  const speedRatio = Math.min(100, (ownPose.speed / BOOST_MAX_SPEED) * 100);

  const hasDriftCharge = drivingTelemetry.driftCharge > 1;
  const rushLabel = ["BUILDING", "LOCAL", "EXPRESS", "OVERNIGHT"][drivingTelemetry.driftTier];

  const speedStyle: MeterStyle = {
    "--speed": `${Math.max(8, speedRatio)}%`,
    "--boost": `${drivingTelemetry.boost}%`,
  };

  const draftStyle: MeterStyle = {
    "--draft": `${(drivingTelemetry.draft / MAX_DRAFT) * 100}%`,
  };

  const chargeStyle: MeterStyle = {
    "--charge": `${Math.min(100, (drivingTelemetry.driftCharge / MAX_DRIFT_CHARGE) * 100)}%`,
  };

  return (
    <div className={hudClassName(hasDriftCharge)}>
      <div className="hud-speed-lines" aria-hidden="true" />

      <OrderProgress mode={mode} self={self} />
      <button type="button" className="hud-leave" onClick={leaveRoom}>
        ← CHANGE MODE / LEAVE
      </button>

      <DestinationBanner mode={mode} self={self} target={target}>
        {checkpoint && course ? <SplitFlag course={course} /> : null}
      </DestinationBanner>
      <RacePanel mode={mode} self={self} now={now} />
      <section
        className="speed-cluster"
        style={speedStyle}
        aria-label={`${speed} kilometers per hour, ${Math.round(drivingTelemetry.boost)} percent boost`}
      >
        <div className="speed-dial">
          <strong>{speed}</strong>
          <span>KM/H</span>
        </div>
        <div className="boost-meter">
          <i />
          <b>{drivingTelemetry.padPulse > 0 ? "TURBO" : "BOOST"}</b>
        </div>
      </section>

      <Minimap
        city={city}
        target={target?.stop}
        dropoff={self.leg === "dropoff"}
        checkpoint={checkpoint}
      />
      <button
        type="button"
        className="recovery-button"
        disabled={drivingTelemetry.recoverySeconds > 0}
        onClick={(event) => {
          requestCarRecovery();
          event.currentTarget.blur();
        }}
        title="Return to a clear nearby street (R)"
      >
        <kbd>R</kbd> RESET CAR
      </button>
      <CityViewButton />
      {drivingTelemetry.recoverySeconds > 0 && (
        <output className="recovery-toast">BACK ON THE ROAD</output>
      )}

      <div
        className={`air-gauge ${drivingTelemetry.airborne ? "is-visible" : ""} ${drivingTelemetry.tricking ? "is-tricking" : ""}`}
      >
        <b>AIR</b>
        <span>{drivingTelemetry.airTime.toFixed(1)}s</span>
        <small className="trick-keys">
          TAP IN THE AIR · <kbd>SPACE</kbd>+◀▶ SPIN · <kbd>SPACE</kbd>+▲▼ FLIP · <kbd>SHIFT</kbd>+◀▶
          ROLL
        </small>
      </div>

      <div
        className={`slipstream-gauge ${drivingTelemetry.draft > 0 ? "is-visible" : ""} ${drivingTelemetry.draft >= SLINGSHOT_MIN_DRAFT ? "is-armed" : ""}`}
        style={draftStyle}
        aria-hidden={drivingTelemetry.draft === 0}
      >
        <b>SLIPSTREAM</b>
        <i />
        <small>
          {drivingTelemetry.draft >= SLINGSHOT_MIN_DRAFT
            ? "SWERVE OUT TO SLINGSHOT"
            : "STAY IN THE WAKE"}
        </small>
      </div>

      <div
        className={`stunt-callout ${drivingTelemetry.callout ? "is-visible" : ""}`}
        aria-live="polite"
      >
        <strong>{drivingTelemetry.callout}</strong>
        <span>+{Math.round(drivingTelemetry.calloutScore)}</span>
      </div>
      <div className={`combo-strip ${drivingTelemetry.combo > 1 ? "is-visible" : ""}`}>
        <b>x{Math.max(1, drivingTelemetry.combo)}</b> COMBO
      </div>
      <div
        className={`rush-meter rush-tier-${drivingTelemetry.driftTier} ${hasDriftCharge ? "is-visible" : ""}`}
        style={chargeStyle}
        aria-hidden={!hasDriftCharge}
      >
        <meter
          className="rush-native-meter"
          aria-label={`Delivery rush charge, ${rushLabel}`}
          min={0}
          max={MAX_DRIFT_CHARGE}
          value={drivingTelemetry.driftCharge}
        />
        <header>
          <b>DRIFT CHARGE</b>
          <span>{rushLabel}</span>
        </header>
        <div>
          <i />
          <em />
          <em />
          <em />
        </div>
        <small>RELEASE SPACE</small>
      </div>
    </div>
  );
}

function Reconnect() {
  const rejoinButton = useRef<HTMLButtonElement>(null);

  // The lobby's Ready button is disabled while disconnected, so move keyboard focus here.
  useEffect(() => {
    rejoinButton.current?.focus();
  }, []);

  return (
    <div className="modal-backdrop">
      <section className="arcade-panel reconnect-panel">
        <h2>CONNECTION LOST</h2>
        <p>Your taxi is waiting at the curb.</p>
        <button
          ref={rejoinButton}
          type="button"
          className="arcade-button arcade-button-primary"
          onClick={rejoin}
        >
          REJOIN RACE
        </button>
        <button type="button" className="leave-room" onClick={leaveRoom}>
          RETURN TO MODES
        </button>
      </section>
    </div>
  );
}

export function WinnerScreen() {
  const standings = useGameStore((state) => state.standings) ?? [];
  const mode = useGameStore((state) => state.mode);
  const record = useGameStore((state) => state.sprintResult?.record);

  const tied =
    mode === "rush" &&
    standings.length > 1 &&
    standings[0]?.deliveries === standings[1]?.deliveries;

  return (
    <div className="modal-backdrop winner-backdrop">
      <section className="arcade-panel winner-panel">
        <div className="panel-kicker">{GAME_MODES[mode].name.toUpperCase()}</div>
        <h1 className={record ? "is-record" : ""}>
          {record ? "NEW RECORD!" : mode === "rush" ? "TIME'S UP!" : "RACE COMPLETE!"}
        </h1>
        {mode === "checkpoint" && <SprintResultPanel />}
        {tied && <p className="result-tie">A SHARED FIRST PLACE!</p>}
        {standings.map((player, index) => (
          <div
            className={
              index === 0 || (tied && player.deliveries === standings[0]?.deliveries)
                ? "winner-row is-first"
                : "winner-row"
            }
            key={player.id}
          >
            <b>
              {mode === "rush"
                ? standings.findIndex((entry) => entry.deliveries === player.deliveries) + 1
                : index + 1}
            </b>
            <span>{player.name}</span>
            <em>
              {mode === "checkpoint"
                ? `${player.checkpointIndex} / ${CHECKPOINT_COUNT} GATES`
                : `${player.deliveries} DELIVERIES`}
            </em>
          </div>
        ))}
        <small>RETURNING TO THE GRID…</small>
        <button type="button" className="leave-room" onClick={leaveRoom}>
          CHOOSE ANOTHER MODE
        </button>
      </section>
    </div>
  );
}
