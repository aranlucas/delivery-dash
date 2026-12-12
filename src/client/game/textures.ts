import * as THREE from "three";
import { mulberry32 } from "../../shared/rng";

/** One facade tile covers this much of the world, so windows keep a constant size on every block. */
export const FACADE_TILE_X = 9;

const FACADE_TILE_Y = 11;

// Fit whole storeys between the pavement and cornice, including on short buildings.
export function storeys(height: number, rows: number) {
  return Math.max(1, Math.round((height * rows) / FACADE_TILE_Y));
}

const canvas = (size: number) => {
  const element = document.createElement("canvas");
  element.width = element.height = size;

  const context = element.getContext("2d");

  if (!context) {
    throw new Error("A 2D canvas context is required to create world textures");
  }

  return [element, context] as const;
};

const finish = (element: HTMLCanvasElement, repeat = 1) => {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;

  if (repeat !== 1) {
    texture.repeat.set(repeat, repeat);
  }

  return texture;
};

/** Speckle a rectangle with fine grain so flat fills never read as plastic. */
function grain(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  size: number,
  count: number,
  alpha: number,
) {
  for (let i = 0; i < count; i++) {
    const shade = Math.floor(rng() * 255);
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
}

type FacadeStyle = {
  wall: string;
  wallDark: string;
  frame: string;
  glass: string;
  /** Windows per tile, and how much of the bay each one fills. */
  columns: number;
  rows: number;
  fill: [number, number];
  /** Continuous glazing bands instead of punched openings. */
  banded?: boolean;
  seed: number;
};

/** Shared by the sky and the car's reflections. Paint the cloud banks once at load. */
export function makeHarborSky() {
  const [element, ctx] = canvas(2048);
  element.height = 1024;
  ctx.scale(2, 2);
  const rng = mulberry32(513);
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, "#103b9e");
  sky.addColorStop(0.36, "#0436cb");
  sky.addColorStop(0.45, "#008aff");
  sky.addColorStop(0.5, "#cbebff");
  sky.addColorStop(0.51, "#f9e4c6");
  sky.addColorStop(0.57, "#53627b");
  sky.addColorStop(1, "#182139");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);

  for (let bank = 0; bank < 36; bank++) {
    const x = ((bank + rng()) * 1024) / 36;
    const y = 198 + rng() * 51;
    const span = 9 + rng() * 27;

    for (const offset of [-1024, 0, 1024]) {
      if (x + offset < -70 || x + offset > 1094) {
        continue;
      }

      const fluff = mulberry32(bank);
      const shade = ctx.createLinearGradient(0, y - span * 0.45, 0, y + 4);
      shade.addColorStop(0, "#fffdf1");
      shade.addColorStop(0.56, "#eaf3ff");
      shade.addColorStop(1, "#6598cf");
      ctx.fillStyle = shade;
      ctx.beginPath();

      for (let j = -7; j <= 7; j++) {
        const radius = span * (0.07 + fluff() * 0.2) * (1 - Math.abs(j) / 10);
        const cx = x + offset + (j * span) / 7;
        const cy = y - radius;
        ctx.moveTo(cx + radius * 1.25, cy);
        ctx.ellipse(cx, cy, radius * 1.25, radius + 1, 0, 0, Math.PI * 2);

        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 7;
          const puff = radius * (0.18 + fluff() * 0.34);
          const px = cx + Math.cos(a) * radius * 1.12;
          const py = cy - Math.sin(a) * radius;
          ctx.moveTo(px + puff, py);
          ctx.arc(px, py, puff, 0, Math.PI * 2);
        }
      }

      ctx.fill();
    }
  }

  const texture = finish(element);
  texture.mapping = THREE.EquirectangularReflectionMapping;

  return texture;
}

/**
 * Facade pair: an albedo canvas and a matching emissive canvas that lights the same windows warm.
 * Tiles seamlessly, so a tower is one instanced box with the texture repeated per storey.
 */
export function makeFacade(style: FacadeStyle) {
  const size = 512;
  const [mapCanvas, map] = canvas(size);
  const [glowCanvas, glow] = canvas(size);
  const rng = mulberry32(style.seed);

  map.fillStyle = style.wall;
  map.fillRect(0, 0, size, size);
  glow.fillStyle = "#000";
  glow.fillRect(0, 0, size, size);

  const bayW = size / style.columns;
  const bayH = size / style.rows;

  // Storey bands: a slightly darker spandrel under every floor line.
  for (let r = 0; r < style.rows; r++) {
    map.fillStyle = style.wallDark;
    map.fillRect(0, r * bayH + bayH * 0.86, size, bayH * 0.14);
  }

  if (style.banded) {
    for (let r = 0; r < style.rows; r++) {
      map.fillStyle = style.frame;
      map.fillRect(0, r * bayH + bayH * 0.1, size, bayH * 0.02);
    }
  }

  for (let c = 0; c < style.columns; c++) {
    for (let r = 0; r < style.rows; r++) {
      const w = bayW * style.fill[0];
      const h = bayH * style.fill[1];

      const x = c * bayW + (bayW - w) / 2;
      const y = r * bayH + (bayH - h) / 2;

      const lit = rng() < 0.17;
      map.fillStyle = "rgba(35,19,36,.3)";
      map.fillRect(x - 5, y - 4, w + 10, h + 14);
      map.fillStyle = style.frame;
      map.fillRect(x - 4, y - 4, w + 8, h + 8);
      const glass = map.createLinearGradient(x, y, x + w * 0.22, y + h);
      glass.addColorStop(0, lit ? "#ffd27a" : "#163054");
      glass.addColorStop(0.2, lit ? "#fff5c9" : "#6ea2bf");
      glass.addColorStop(0.62, lit ? "#ffdf9e" : "#416082");
      glass.addColorStop(0.63, lit ? "#ffc97f" : "#304765");
      glass.addColorStop(1, style.glass);
      map.fillStyle = glass;
      map.fillRect(x, y, w, h);
      map.fillStyle = style.frame;
      map.fillRect(x + w * 0.49, y, 3, h);
      map.fillRect(x, y + h * 0.28, w, 3);
      map.fillStyle = "#fff7db";
      map.fillRect(x - 7, y + h + 2, w + 14, 5);

      glow.fillStyle = lit ? "#ffce8b" : "#528fc8";
      glow.fillRect(x, y, w, h);
    }
  }

  grain(map, rng, size, 900, 0.05);

  const mapTexture = finish(mapCanvas);
  const glowTexture = finish(glowCanvas);

  return { mapTexture, glowTexture };
}

export const FACADE_STYLES: FacadeStyle[] = [
  // Downtown: curtain wall, wide glazing bands, cool glass.
  {
    wall: "#c9d6e0",
    wallDark: "#a9bccb",
    frame: "#7d8b98",
    glass: "#20455f",
    columns: 4,
    rows: 5,
    fill: [0.86, 0.6],
    banded: true,
    seed: 7,
  },
  // Midtown: masonry with punched windows and deep reveals.
  {
    wall: "#e8cfa6",
    wallDark: "#cbaf87",
    frame: "#ffebc4",
    glass: "#173445",
    columns: 4,
    rows: 5,
    fill: [0.5, 0.62],
    seed: 19,
  },
  // Outskirts: stucco, smaller openings, more wall.
  {
    wall: "#f0dcc2",
    wallDark: "#d8c2a6",
    frame: "#fff1d8",
    glass: "#1d3a4a",
    columns: 3,
    rows: 4,
    fill: [0.57, 0.58],
    seed: 31,
  },
];

/** Enamel shop signs. One texture per business is shared by every branch. */
export function makeMarquee(name: string, paint: string) {
  const [element, ctx] = canvas(512);
  element.height = 96;
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = "#ffde89";
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 500, 84);
  ctx.fillStyle = "#ffde89";

  for (const x of [45, 467]) {
    ctx.beginPath();

    for (let i = 0; i < 10; i++) {
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 ? 12 : 27;
      ctx.lineTo(x + Math.cos(angle) * r, 48 + Math.sin(angle) * r);
    }

    ctx.fill();
  }

  ctx.font = "italic 900 76px Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillStyle = "#241938";
  ctx.fillText(name, 259, 54, 346);
  ctx.fillStyle = "#fff8d4";
  ctx.fillText(name, 256, 50, 346);

  return finish(element);
}

/** Lamp-post pennant with a double star and racing checks, legible from either side. */
export function makeFestivalBanner() {
  const [element, ctx] = canvas(128);
  element.height = 256;
  const gradient = ctx.createLinearGradient(0, 0, 30, 256);
  gradient.addColorStop(0, "#ffb414");
  gradient.addColorStop(1, "#df260b");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 256);

  for (const y of [0, 224]) {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = "#fff0c0";
      ctx.fillRect(i * 16, y + (i % 2) * 16, 16, 16);
    }
  }

  for (const [y, scale] of [
    [76, 0.54],
    [159, 1],
  ]) {
    ctx.fillStyle = y === 76 ? "#fff3b7" : "#09204e";
    ctx.strokeStyle = "#ffda45";
    ctx.lineWidth = 5;
    ctx.beginPath();

    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = (i % 2 ? 25 : 61) * scale;
      ctx.lineTo(64 + Math.cos(a) * r, y + Math.sin(a) * r);
    }

    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }

  return finish(element);
}

export function makeAwning(paint: string) {
  const [element, ctx] = canvas(128);
  ctx.fillStyle = "#fff4d4";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = paint;

  for (let x = 0; x < 128; x += 16) {
    ctx.fillRect(x, 0, 8, 128);
  }

  return finish(element);
}

/** Backlit shelving behind blue glass, with reflected bands of daylight. */
export function makeDisplayWindow() {
  const [element, ctx] = canvas(512);
  element.height = 160;
  const rng = mulberry32(1986);
  const wall = ctx.createLinearGradient(0, 0, 0, 160);
  wall.addColorStop(0, "#061525");
  wall.addColorStop(0.53, "#366580");
  wall.addColorStop(1, "#101929");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, 512, 160);

  for (let x = 12; x < 500; x += 60) {
    ctx.fillStyle = "#0d1c27";
    ctx.fillRect(x, 0, 2, 50);
    ctx.fillStyle = "#ffca60";
    ctx.fillRect(x - 8, 48, 18, 5);
    const pool = ctx.createRadialGradient(x, 55, 1, x, 55, 32);
    pool.addColorStop(0, "#ffb545bc");
    pool.addColorStop(1, "#ffb54500");
    ctx.fillStyle = pool;
    ctx.fillRect(x - 32, 23, 64, 64);
  }

  for (const y of [92, 117]) {
    ctx.fillStyle = "#1b1925";
    ctx.fillRect(0, y, 512, 5);

    for (let x = 0; x < 512; x += 13) {
      const h = 6 + rng() * 13;
      ctx.fillStyle = ["#c35136", "#ffb349", "#216979", "#a67646", "#24394b"][
        Math.floor(rng() * 5)
      ];
      ctx.fillRect(x, y - h, 10, h);
    }
  }

  ctx.fillStyle = "#132539";
  ctx.fillRect(0, 125, 512, 35);
  ctx.transform(1, 0, -0.5, 1, 0, 0);
  ctx.fillStyle = "#c2eeff27";

  for (let x = 55; x < 610; x += 125) {
    ctx.fillRect(x, 0, 27, 130);
    ctx.fillRect(x + 31, 0, 7, 130);
  }

  return finish(element);
}

/** Worn asphalt: grain, darker repair patches, and a few hairline cracks. */
export function makeAsphaltTexture() {
  const size = 512;
  const [element, ctx] = canvas(size);
  const rng = mulberry32(11);
  ctx.fillStyle = "#433e3c";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(${18 + rng() * 26},${20 + rng() * 26},${24 + rng() * 26},0.16)`;

    const w = 30 + rng() * 70;
    const h = 20 + rng() * 60;

    ctx.beginPath();
    ctx.roundRect(rng() * size, rng() * size, w, h, 8);
    ctx.fill();
  }

  ctx.strokeStyle = "rgba(12,14,17,0.38)";
  ctx.lineWidth = 0.8;

  for (let i = 0; i < 9; i++) {
    let x = rng() * size;
    let y = rng() * size;

    ctx.beginPath();
    ctx.moveTo(x, y);

    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 34;
      y += (rng() - 0.5) * 34;
      ctx.lineTo(x, y);
    }

    ctx.stroke();
  }

  grain(ctx, rng, size, 42000, 0.085);

  return finish(element, 72);
}

/** Paving slabs for the block surfaces, with joints and a little colour drift per slab. */
export function makePavingTexture() {
  const size = 256;
  const cells = 6;

  const [element, ctx] = canvas(size);
  const rng = mulberry32(23);
  ctx.fillStyle = "#8d8578";
  ctx.fillRect(0, 0, size, size);
  const step = size / cells;

  for (let c = 0; c < cells; c++) {
    for (let r = 0; r < cells; r++) {
      const shade = 208 + Math.floor(rng() * 26);
      ctx.fillStyle = `rgb(${shade},${shade - 12},${shade - 32})`;
      ctx.fillRect(c * step + 1.5, r * step + 1.5, step - 3, step - 3);
    }
  }

  grain(ctx, rng, size, 1400, 0.06);

  return finish(element, 5);
}

/** Mown grass for the park blocks: banded mowing stripes plus tuft noise. */
export function makeGrassTexture() {
  const size = 256;
  const [element, ctx] = canvas(size);
  const rng = mulberry32(29);
  ctx.fillStyle = "#4aa855";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "rgba(255,255,255,0.06)" : "rgba(0,40,0,0.08)";
    ctx.fillRect(0, (i * size) / 8, size, size / 8);
  }

  for (let i = 0; i < 2200; i++) {
    const green = 120 + Math.floor(rng() * 90);
    ctx.fillStyle = `rgba(${green * 0.45},${green},${green * 0.5},0.35)`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 2.5);
  }

  return finish(element, 4);
}

/** One graphic per jump: warm hazard shoulders, grippy deck panels and clear launch arrows. */
export function makeRampHazardTexture() {
  const size = 512;
  const [element, ctx] = canvas(size);
  const rng = mulberry32(31);
  ctx.fillStyle = "#253740";
  ctx.fillRect(0, 0, size, size);
  grain(ctx, rng, size, 6200, 0.065);
  ctx.fillStyle = "#d7a440";

  for (const x of [12, size - 34]) {
    ctx.fillRect(x, 0, 22, size);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, 0, 22, size);
    ctx.clip();
    ctx.strokeStyle = "#273941";
    ctx.lineWidth = 11;

    for (let y = -24; y < size + 24; y += 34) {
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 32, y + 30);
      ctx.stroke();
    }

    ctx.restore();
  }

  ctx.strokeStyle = "rgba(150,174,178,0.24)";
  ctx.lineWidth = 2;

  for (const y of [96, 208, 320, 432]) {
    ctx.beginPath();
    ctx.moveTo(44, y);
    ctx.lineTo(size - 44, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#f6d879";

  for (const y of [94, 226, 358]) {
    ctx.beginPath();
    ctx.moveTo(128, y + 40);
    ctx.lineTo(256, y - 12);
    ctx.lineTo(384, y + 40);
    ctx.lineTo(384, y + 61);
    ctx.lineTo(256, y + 9);
    ctx.lineTo(128, y + 61);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = "#a9b9ba";
  ctx.fillRect(44, size - 10, size - 88, 8);

  return finish(element);
}

/** Poured concrete for the expressway ramps and deck soffits. */
export function makeConcreteTexture() {
  const size = 256;
  const [element, ctx] = canvas(size);
  const rng = mulberry32(37);
  ctx.fillStyle = "#9aa0a6";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = "rgba(120,126,132,0.5)";
    ctx.fillRect(0, (i * size) / 5, size, 2);
  }

  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(${130 + rng() * 40},${134 + rng() * 40},${140 + rng() * 40},0.4)`;
    ctx.beginPath();
    ctx.ellipse(rng() * size, rng() * size, 6 + rng() * 22, 5 + rng() * 16, rng() * 3, 0, 7);
    ctx.fill();
  }

  grain(ctx, rng, size, 1800, 0.07);

  return finish(element);
}

/** Cyan chevrons pointing along the pad, shared by every boost strip. */
export function makeBoostPadTexture() {
  const size = 128;
  const [element, ctx] = canvas(size);
  ctx.translate(0, size);
  ctx.scale(1, -1);
  ctx.fillStyle = "#04222c";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3; i++) {
    const y = 14 + i * 38;
    ctx.fillStyle = i === 2 ? "#b6fbff" : "#5ff0ff";
    ctx.beginPath();
    ctx.moveTo(size / 2, y);
    ctx.lineTo(size - 12, y + 22);
    ctx.lineTo(size - 12, y + 34);
    ctx.lineTo(size / 2, y + 12);
    ctx.lineTo(12, y + 34);
    ctx.lineTo(12, y + 22);
    ctx.closePath();
    ctx.fill();
  }

  return finish(element);
}

/** Tapered light shaft with a white-hot core, fading to clear along all exposed edges. */
export function makeBeaconGlow() {
  const [element, ctx] = canvas(256);
  const light = ctx.createLinearGradient(0, 0, 256, 0);

  for (const x of [0, 0.27, 0.43, 0.485, 0.5, 0.515, 0.57, 0.73, 1]) {
    const d = Math.abs(x - 0.5);
    light.addColorStop(x, `rgba(255,255,255,${Math.exp(-d * 12)})`);
  }

  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = "destination-in";
  const fade = ctx.createLinearGradient(0, 0, 0, 256);
  fade.addColorStop(0, "transparent");
  fade.addColorStop(0.65, "rgba(0,0,0,0.55)");
  fade.addColorStop(1, "black");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 256, 256);

  return finish(element);
}

/** Feathered clumps keep the edges of an expanding tyre plume soft against the road. */
export function makeTyreSmoke() {
  const [element, ctx] = canvas(128);
  const rng = mulberry32(191);

  for (let i = 0; i < 36; i++) {
    const angle = rng() * Math.PI * 2;
    const distance = rng() * 37;
    const x = 64 + Math.cos(angle) * distance;
    const y = 64 + Math.sin(angle) * distance;
    const puff = ctx.createRadialGradient(x, y, 0, x, y, 17 + rng() * 11);
    puff.addColorStop(0, "rgba(255,253,238,.4)");
    puff.addColorStop(1, "rgba(211,225,242,0)");
    ctx.fillStyle = puff;
    ctx.fillRect(x - 28, y - 28, 56, 56);
  }

  return finish(element);
}
