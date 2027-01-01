import { useEffect, useRef, useState } from "react";
import { skies, stock, useLab, resetLab } from "../game/drive-lab";
import { useGameStore } from "../store";
import "./drive-lab.css";

const controls = [
  ["power", "Engine", 0.5, 1.6, 0.05],
  ["grip", "Grip", 0.4, 1.8, 0.05],
  ["suspension", "Springs", 0.5, 1.8, 0.05],
  ["gravity", "Gravity", 22, 65, 1],
  ["bounce", "Rebound", 0, 1, 0.05],
] as const;

export function DriveLab() {
  const [open, setOpen] = useState(false);
  const skyClicked = useRef(false);
  const { sky, tuning, playing, ready } = useLab();

  const driving = useGameStore((s) => s.phase === "racing" && s.cameraMode !== "city");

  useEffect(() => () => resetLab(), []);
  useEffect(() => {
    if (!driving) {
      useLab.setState({ playing: false });

      return;
    }

    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === "F2") {
        e.preventDefault();
        setOpen((v) => !v);
      }

      if (e.key.toLowerCase() === "c" && ready) {
        useLab.setState({ playing: !playing });
      }

      if (e.key === "Escape") {
        setOpen(false);
        useLab.setState({ playing: false });
      }
    };

    window.addEventListener("keydown", key);

    return () => window.removeEventListener("keydown", key);
  }, [driving, ready, playing]);

  if (!driving) {
    return null;
  }

  if (playing) {
    return (
      <button
        type="button"
        className="crash-stop"
        onClick={() => useLab.setState({ playing: false })}
      >
        ● CRASH CAM · C TO EXIT
      </button>
    );
  }

  return (
    <aside className="drive-lab">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        F2 / {open ? "CLOSE" : "GARAGE"}
      </button>
      {ready && (
        <button type="button" onClick={() => useLab.setState({ playing: true })}>
          C / REPLAY
        </button>
      )}
      {open && (
        <section>
          <h2>GARAGE</h2>
          <label>
            Sky
            <select
              value={sky}
              onPointerDown={() => {
                skyClicked.current = true;
              }}
              onKeyDown={() => {
                skyClicked.current = false;
              }}
              onChange={(e) => {
                useLab.setState({ sky: skies[e.target.selectedIndex] });

                // Hand the arrow keys back to the car, but leave keyboard users on the control.
                if (skyClicked.current) {
                  e.target.blur();
                }
              }}
            >
              {skies.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {controls.map(([id, label, min, max, step]) => (
            <label key={id}>
              {label}
              <input
                type="range"
                aria-label={label}
                min={min}
                max={max}
                step={step}
                value={tuning[id]}
                onPointerUp={(e) => e.currentTarget.blur()}
                onChange={(e) =>
                  useLab.setState({ tuning: { ...tuning, [id]: e.target.valueAsNumber } })
                }
              />
              <output>{tuning[id].toFixed(step === 1 ? 0 : 2)}</output>
            </label>
          ))}
          <button type="button" onClick={() => useLab.setState({ sky: "Cycle", tuning: stock })}>
            RESTORE STOCK
          </button>
        </section>
      )}
    </aside>
  );
}
