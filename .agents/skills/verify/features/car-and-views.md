# Car and views

The player drives a taxi through the city, can put it back on the road, and can look at the map or the whole island.

## Sub-features

- Walls stop the car
- Reset to a nearby street
- Full map
- City View, which holds the car in place

## How to get to it (user POV)

During a race press **R** to reset, **M** for the map and **V** for City View. Each has a button too.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md).

1. Start alone and swerve until a wall stops the car. `top` is above 20 and `now` is under 3 while **w** is still held. `wall.png` shows the car outside the building.

   ```sh
   host 'Delivery Race'; tap 'READY TO RACE'; see 'KM/H'
   pw --raw run-code "async page => { const speed = async () => parseInt(await page.locator('.speed-dial strong').innerText()); let top = 0, now = 0; await page.keyboard.down('w'); for (let i = 0; i < 300; i++) { if (i % 20 === 5) await page.keyboard.down('d'); if (i % 20 === 13) await page.keyboard.up('d'); now = await speed(); top = Math.max(top, now); if (top > 20 && now < 3) break; await page.waitForTimeout(100); } await page.screenshot({ path: 'wall.png' }); await page.keyboard.up('d'); await page.keyboard.up('w'); return { top, now }; }"
   ```

2. Reset. `BACK ON THE ROAD` appears, and `reset.png` shows the car on a street.

   ```sh
   quiet press r; see 'BACK ON THE ROAD'; quiet screenshot --filename=reset.png
   ```

3. Press **v** while holding **w**. City View says `Your car is held in place`. After closing it, both readings are equal: the car did not drive on.

   ```sh
   pw --raw run-code "async page => { const metres = () => page.locator('.destination-banner b').innerText(); await page.keyboard.down('w'); await page.waitForTimeout(500); await page.keyboard.press('v'); await page.getByText('Your car is held in place').waitFor(); await page.waitForTimeout(1500); await page.getByRole('button', { name: 'OVERHEAD' }).click(); await page.screenshot({ path: 'city.png' }); await page.keyboard.up('w'); await page.keyboard.press('Escape'); await page.locator('.speed-dial').waitFor(); await page.waitForTimeout(1500); const first = await metres(); await page.waitForTimeout(1500); return [first, await metres()]; }"
   ```

   `city.png` shows the island from above.

4. Open and close the map with its key. `Close map` appears, then `Expand map`.

   ```sh
   quiet press m; pw --raw eval '() => document.querySelector(".minimap").ariaLabel'; quiet press Escape; pw --raw eval '() => document.querySelector(".minimap").ariaLabel'
   pw console error
   ```

## Gotchas

- The city is random, so each run meets another wall. If `now` stays high, no wall was met in 30 seconds: run the step again.
- When frames stay under 30 FPS for about five seconds, the app lowers sharpness and then drops the soft contact shadows until the page reloads. A flatter picture later in a run is by design.
