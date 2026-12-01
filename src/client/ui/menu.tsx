import { useState, type CSSProperties } from "react";
import { DEFAULT_MODE, GAME_MODES, GAME_MODE_IDS, type GameMode } from "../../shared/game-modes";
import { connect } from "../net";
import { useGameStore } from "../store";

const randomCode = () =>
  Array.from({ length: 4 }, () => String.fromCodePoint(65 + Math.floor(Math.random() * 26))).join(
    "",
  );

interface ModeStyle extends CSSProperties {
  "--mode-color": string;
}

function modeStyle(id: (typeof GAME_MODE_IDS)[number]): ModeStyle {
  return { "--mode-color": GAME_MODES[id].color };
}

interface MenuProps {
  onGameIntent: () => void;
}

export function Menu({ onGameIntent }: MenuProps) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<GameMode>(DEFAULT_MODE);
  const error = useGameStore((state) => state.lastError);
  const connecting = useGameStore((state) => state.connecting);

  const go = (room: string) => {
    if (!name.trim() || connecting) {
      return;
    }

    onGameIntent();
    connect(room.toUpperCase(), name.trim(), mode);
  };

  return (
    <main className="arcade-menu">
      <div className="menu-speed-lines" aria-hidden="true" />
      <div className="menu-road" aria-hidden="true" />
      <section className="menu-shell">
        <h1 className="arcade-logo" aria-label="Dash Rush">
          <span>DASH</span>
          <strong>RUSH</strong>
          <small>ONE CITY. FOUR WAYS TO PLAY.</small>
        </h1>

        <section className="control-strip" aria-label="Keyboard driving controls">
          <p id="driving-requirements" className="keyboard-note">
            Keyboard required · WASD or arrows to drive
          </p>
          <ul className="control-keys">
            <li>
              <kbd>WASD</kbd> DRIVE
            </li>
            <li>
              <kbd>SPACE</kbd> DRIFT · RELEASE TO RUSH
            </li>
            <li>
              <kbd>SHIFT</kbd> BOOST
            </li>
            <li>
              <kbd>E</kbd> HOP · AT A LIP TO OLLIE
            </li>
            <li>
              <kbd>SPACE</kbd>/<kbd>SHIFT</kbd> + STEER IN AIR · TRICKS
            </li>
            <li>
              <kbd>R</kbd> RESET CAR
            </li>
          </ul>
        </section>

        <div
          className="start-panel arcade-panel"
          onPointerEnter={onGameIntent}
          onFocusCapture={onGameIntent}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              go(randomCode());
            }}
          >
            <label htmlFor="driver-name">DRIVER NAME</label>
            <input
              id="driver-name"
              name="driver_name"
              aria-describedby="driving-requirements"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Enter your name"
              maxLength={20}
              autoComplete="off"
              disabled={connecting}
            />
            <fieldset className="mode-picker" disabled={connecting}>
              <legend>CHOOSE YOUR MODE</legend>
              <div className="mode-options">
                {GAME_MODE_IDS.map((id, index) => (
                  <label
                    className={`mode-option ${mode === id ? "is-selected" : ""}`}
                    key={id}
                    style={modeStyle(id)}
                  >
                    <input
                      type="radio"
                      name="game-mode"
                      value={id}
                      checked={mode === id}
                      onChange={() => setMode(id)}
                    />
                    <span className="mode-number" aria-hidden="true">
                      0{index + 1}
                    </span>
                    <strong>{GAME_MODES[id].name}</strong>
                    <small>{GAME_MODES[id].tagline}</small>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="mode-description" aria-live="polite">
              {GAME_MODES[mode].description}
            </p>
            <button
              className="arcade-button arcade-button-primary"
              type="submit"
              disabled={!name.trim() || connecting}
            >
              {connecting
                ? "CONNECTING…"
                : mode === "free"
                  ? "EXPLORE THE CITY"
                  : "START A NEW RACE"}
            </button>
          </form>
          <div className="join-divider">
            <span>JOIN A CREW · PLAY THEIR MODE</span>
          </div>
          <form
            className="join-row"
            onSubmit={(event) => {
              event.preventDefault();

              if (code.length === 4) {
                go(code);
              }
            }}
          >
            <label htmlFor="room-code" id="room-format">
              Room code · 4 letters
            </label>
            <input
              id="room-code"
              aria-label="Room code"
              aria-describedby="room-format"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="go"
              disabled={connecting}
              name="room_code"
              autoComplete="off"
              value={code}
              onChange={(event) =>
                setCode(
                  event.target.value
                    .toUpperCase()
                    .replaceAll(/[^A-Z]/g, "")
                    .slice(0, 4),
                )
              }
              placeholder="ABCD"
              inputMode="text"
            />
            <button
              className="arcade-button arcade-button-secondary"
              type="submit"
              disabled={!name.trim() || code.length !== 4 || connecting}
            >
              JOIN
            </button>
          </form>
          {error ? (
            <p className="arcade-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </section>
    </main>
  );
}
