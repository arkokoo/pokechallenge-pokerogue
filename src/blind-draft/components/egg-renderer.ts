/**
 * Dynamically recolors PokéRogue's pixel-art egg sprite (/images/egg/egg.png + egg.json)
 * using all 3 dominant colors of the hidden Pokémon with crisp pixel-exact region mapping:
 * - Primary (colors[0]): 4-tone cel-shaded egg shell (highlight, base, mid, lower shadow)
 * - Secondary (colors[1]): Right-middle + bottom-left spots
 * - Accent (colors[2]): Top-left + center spots (clearly visible in the well-lit upper zone)
 */

const ZONE_TRANSPARENT = 0;
const ZONE_OUTLINE_DARK = 1;
const ZONE_OUTLINE_SOFT = 2;
const ZONE_SHELL_HI = 3;
const ZONE_SHELL_BASE = 4;
const ZONE_SHELL_MID = 5;
const ZONE_SHELL_SHADOW = 6;
const ZONE_SPOT_A_HI = 7;
const ZONE_SPOT_A_BASE = 8;
const ZONE_SPOT_A_SHADOW = 9;
const ZONE_SPOT_B_HI = 10;
const ZONE_SPOT_B_BASE = 11;
const ZONE_SPOT_B_SHADOW = 12;

interface EggTemplate {
  w: number;
  h: number;
  zones: Uint8Array;
}

let cachedEggTemplate: Promise<EggTemplate> | null = null;

function buildEggTemplate(img: HTMLImageElement, frame: { x: number; y: number; w: number; h: number }): EggTemplate {
  const { w, h } = frame;
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext("2d");
  const zones = new Uint8Array(w * h);
  if (!ctx) return { w, h, zones };

  ctx.drawImage(img, frame.x, frame.y, w, h, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  // Step 1: Identify spot pixels (greenish pixels in egg_0) vs outlines vs shell
  const isSpotMask = new Uint8Array(w * h);
  const lumArr = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const i = idx * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 20) continue;

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      lumArr[idx] = lum;

      if (g > r + 10) {
        isSpotMask[idx] = 1;
      } else if (lum < 0.22) {
        zones[idx] = ZONE_OUTLINE_DARK;
      } else if (lum < 0.42) {
        zones[idx] = ZONE_OUTLINE_SOFT;
      } else if (lum > 0.98) {
        zones[idx] = ZONE_SHELL_HI;
      } else if (lum > 0.9) {
        zones[idx] = ZONE_SHELL_BASE;
      } else if (lum > 0.8) {
        zones[idx] = ZONE_SHELL_MID;
      } else {
        zones[idx] = ZONE_SHELL_SHADOW;
      }
    }
  }

  // Step 2: Connected-component BFS on spots so we split spots cleanly between Color #2 and Color #3
  const visited = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (!isSpotMask[start] || visited[start]) continue;

      const comp: number[] = [];
      const queue: number[] = [start];
      visited[start] = 1;
      let sumX = 0;
      let sumY = 0;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        comp.push(cur);
        const cx = cur % w;
        const cy = (cur / w) | 0;
        sumX += cx;
        sumY += cy;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && isSpotMask[n] && !visited[n]) {
            visited[n] = 1;
            queue.push(n);
          }
        }
      }

      const avgX = sumX / comp.length;
      const avgY = sumY / comp.length;

      // Top-left & center spots -> Spot Group B (Color #3 / Accent, right in the bright focal zone)
      // Right-middle & bottom-left spots -> Spot Group A (Color #2 / Secondary)
      const isAccentSpot = avgY < h * 0.62 && avgX < w * 0.62;

      for (const idx of comp) {
        const lum = lumArr[idx];
        if (isAccentSpot) {
          zones[idx] = lum > 0.8 ? ZONE_SPOT_B_HI : lum > 0.68 ? ZONE_SPOT_B_BASE : ZONE_SPOT_B_SHADOW;
        } else {
          zones[idx] = lum > 0.8 ? ZONE_SPOT_A_HI : lum > 0.68 ? ZONE_SPOT_A_BASE : ZONE_SPOT_A_SHADOW;
        }
      }
    }
  }

  return { w, h, zones };
}

function loadEggTemplate(): Promise<EggTemplate> {
  if (cachedEggTemplate) return cachedEggTemplate;
  cachedEggTemplate = (async () => {
    const jsonRes = await fetch("./images/egg/egg.json");
    const json = await jsonRes.json();
    const firstFrame = json?.textures?.[0]?.frames?.[0]?.frame ?? {
      x: 0,
      y: 0,
      w: 28,
      h: 30,
    };

    const img = new Image();
    img.src = "./images/egg/egg.png";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to load egg sprite"));
    });
    return buildEggTemplate(img, firstFrame);
  })();
  return cachedEggTemplate;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbLum(rgb: [number, number, number]): number {
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function shadeRgb(rgb: [number, number, number], factor: number): [number, number, number] {
  return [
    Math.max(0, Math.min(255, Math.round(rgb[0] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[1] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[2] * factor))),
  ];
}

/**
 * Renders a crisp pixel-art egg canvas tinted with all 3 dominant colors of the Pokémon.
 */
export function createColoredEggCanvas(colors: string[], scale = 4): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 28 * scale;
  canvas.height = 30 * scale;
  canvas.className = "bd-egg-canvas";

  const primary = hexToRgb(colors[0] || "#f5d76e");
  const secondary = hexToRgb(colors[1] || colors[0] || "#e67e22");
  const accent = hexToRgb(colors[2] || colors[1] || colors[0] || "#8e44ad");

  const primaryIsVeryBright = rgbLum(primary) > 0.88;
  const shellBase = primaryIsVeryBright ? shadeRgb(primary, 0.94) : primary;
  const shellHi = primaryIsVeryBright
    ? ([255, 255, 255] as [number, number, number])
    : mixRgb(primary, [255, 255, 255], 0.46);
  const shellMid = shadeRgb(shellBase, 0.88);
  const shellShadow = shadeRgb(shellBase, 0.72);

  const outlineDark = mixRgb([12, 14, 22], primary, 0.12);
  const outlineSoft = mixRgb([26, 30, 42], primary, 0.24);

  const spotAHi = mixRgb(secondary, shellBase, 0.32);
  const spotABase = secondary;
  const spotAShadow = shadeRgb(secondary, 0.75);

  const spotBHi = mixRgb(accent, shellBase, 0.32);
  const spotBBase = accent;
  const spotBShadow = shadeRgb(accent, 0.78);

  const palette: ([number, number, number] | null)[] = [
    null,
    outlineDark,
    outlineSoft,
    shellHi,
    shellBase,
    shellMid,
    shellShadow,
    spotAHi,
    spotABase,
    spotAShadow,
    spotBHi,
    spotBBase,
    spotBShadow,
  ];

  void loadEggTemplate().then(({ w, h, zones }) => {
    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext("2d");
    if (!tctx) return;

    const imgData = tctx.createImageData(w, h);
    const data = imgData.data;

    for (let idx = 0; idx < zones.length; idx++) {
      const z = zones[idx];
      if (z === ZONE_TRANSPARENT) continue;
      const col = palette[z];
      if (!col) continue;
      const i = idx * 4;
      data[i] = col[0];
      data[i + 1] = col[1];
      data[i + 2] = col[2];
      data[i + 3] = 255;
    }

    tctx.putImageData(imgData, 0, 0);

    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
  });

  return canvas;
}
