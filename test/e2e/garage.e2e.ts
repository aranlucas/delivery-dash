import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("driving keys keep working after using garage controls", async ({ app, browser, screen }) => {
  // This only needs the HUD, which a software renderer updates faster at a small size.
  await browser.setViewport({ width: 480, height: 320 });
  await app.open("/");
  await screen.getByLabel("DRIVER NAME", { exact: true }).fill("Tuner");
  await screen.getByText(/^Free Drive$/i).click();
  await screen.getByRole("button", "EXPLORE THE CITY", { exact: true }).click();
  await screen.getByRole("button", "READY TO EXPLORE", { exact: true }).press("Enter");
  await expect(screen.getByRole("button", /CITY VIEW/)).toBeVisible();
  await browser.keyboard.press("F2");

  const grip = screen.getByRole("slider", "Grip");
  await grip.press("ArrowRight");
  await expect(grip).toHaveValue("1.05");
  await browser.keyboard.down("w");
  await expect(screen.getByLabel(/^[1-9]\d* kilometers per hour/)).toBeVisible();
  await browser.keyboard.up("w");

  // The select must see its own arrow keys; the game used to cancel them.
  const cancelled = await browser.evaluate(() => {
    const event = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      cancelable: true,
    });

    document.querySelector(".drive-lab select")?.dispatchEvent(event);

    return event.defaultPrevented;
  });

  expect(cancelled).toBe(false);

  // After a mouse adjustment the arrow keys belong to the car again.
  await grip.click();
  await expect(grip).not.toBeFocused();
});

test("Space works on the rejoin button", async ({ app, browser, screen }) => {
  await app.open("/");
  await browser.evaluate(() => {
    const NativeWebSocket = globalThis.WebSocket;
    globalThis.WebSocket = class extends NativeWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        globalThis.addEventListener("disconnect-room", () => this.close(), { once: true });
      }
    };

    return true;
  });
  await screen.getByLabel("DRIVER NAME", { exact: true }).fill("Recovering Driver");
  await screen.getByText(/^Free Drive$/i).click();
  await screen.getByRole("button", "EXPLORE THE CITY", { exact: true }).click();
  await screen.getByRole("button", "READY TO EXPLORE", { exact: true }).press("Enter");
  await expect(screen.getByRole("button", /CITY VIEW/)).toBeVisible();
  await browser.evaluate(() => globalThis.dispatchEvent(new Event("disconnect-room")));
  await expect(screen.getByRole("button", "REJOIN RACE", { exact: true })).toBeFocused();
  await browser.keyboard.press("Space");
  await expect(screen.getByRole("button", "READY TO EXPLORE", { exact: true })).toBeVisible();
});
