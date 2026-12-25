import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { generateCity } from "../../src/shared/city";
import { dailyCourseSeed, getCheckpoints } from "../../src/shared/game-modes";
import { BOOST_MAX_SPEED } from "../../src/shared/vehicle";

test("a second Checkpoint Sprint races the ghost of the first and shows the split", async ({
  app,
  browser,
  screen,
}) => {
  const city = generateCity(dailyCourseSeed(Date.now()));
  // Two races on a software renderer are slow at full size, and this only reads the HUD.
  await browser.setViewport({ width: 480, height: 320 });
  await app.open("/");
  // Steering through eight gates is slow and fragile here. The page reports a car following today's
  // course at a legal speed instead; the server times it and the game does the rest.
  await browser.evaluate(
    ({ stops, metresPerMs }) => {
      const NativeWebSocket = globalThis.WebSocket;
      globalThis.WebSocket = class extends NativeWebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          let [x, z] = stops[0];
          let last = 0;
          setInterval(() => {
            const now = performance.now();
            const step = (now - last) * metresPerMs;
            last = now;
            // GATES shows the gate being driven to, counting from 1. It is gone between races.
            const gate = Number(/GATES\s*(\d)/.exec(document.body.innerText)?.[1] ?? 0);
            const [targetX, targetZ] = stops[gate];
            const distance = Math.hypot(targetX - x, targetZ - z);
            const part = gate > 0 && distance > step ? step / distance : 1;
            x += (targetX - x) * part;
            z += (targetZ - z) * part;

            if (this.readyState === NativeWebSocket.OPEN) {
              super.send(JSON.stringify({ t: "pos", x, z, y: 0.8, yaw: 0, speed: 0 }));
            }
          }, 80);
        }
        override send(data: string) {
          if (!data.includes('"t":"pos"')) {
            super.send(data);
          }
        }
      };

      return true;
    },
    {
      stops: [city.spawns[0].pos, ...getCheckpoints(city).map(({ stop }) => stop)],
      // The server accepts up to 1.2 times the boost speed.
      metresPerMs: (BOOST_MAX_SPEED * 1.15) / 1000,
    },
  );
  await screen.getByLabel("DRIVER NAME", { exact: true }).fill("Ghost Racer");
  await screen.getByText(/^Checkpoint Sprint$/i).click();
  await expect(screen.getByRole("radio", /Checkpoint Sprint/)).toBeChecked();
  await screen.getByRole("button", "START A NEW RACE", { exact: true }).click();
  await expect(screen.getByText(/Finish a run to set your best/)).toBeVisible();

  const ready = screen.getByRole("button", "READY TO RACE", { exact: true });
  await ready.press("Enter");
  await expect(screen.getByText("GATES")).toBeVisible();
  // The recording follows the car on screen, so it has to leave the grid.
  await browser.keyboard.down("w");
  await expect(screen.getByRole("heading", "NEW RECORD!")).toBeVisible({ timeout: 120_000 });
  await browser.keyboard.up("w");

  // This time the car on screen stays on the grid, so the ghost drives away from it.
  await ready.press("Enter");
  await expect(screen.getByText(/GHOST [1-9]\d* m/i)).toBeVisible();
  // A slow machine can be several gates further on by now. Each gate shows its own split.
  await expect(screen.getByText(/^GATE [1-7]$/)).toBeVisible();
  await expect(screen.getByText(/^[+-]\d+\.\d\d$/)).toBeVisible();
});
