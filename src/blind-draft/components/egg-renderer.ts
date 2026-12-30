/**
 * Dynamically recolors PokéRogue's pixel-art egg sprite (/images/egg/egg.png + egg.json)
 * using the 2-3 dominant colors of the hidden Pokémon.
 */

interface EggAtlasData {
  img: HTMLImageElement;
  frame: { x: number; y: number; w: number; h: number };
}

let cachedEggAtlas: Promise<EggAtlasData> | null = null;

function loadEggAtlas(): Promise<EggAtlasData> {
  if (cachedEggAtlas) return cachedEggAtlas;
  cachedEggAtlas = (async () => {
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
    return { img, frame: firstFrame };
  })();
  return cachedEggAtlas;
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
 * Renders a crisp pixel-art egg canvas tinted with the candidate's dominant colors.
 * Primary color = egg shell, Secondary color = spots/patterns, Accent color = shading/lower rim.
 */
export function createColoredEggCanvas(colors: string[], scale = 4): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 28 * scale;
  canvas.height = 30 * scale;
  canvas.className = "bd-egg-canvas";

  const primary = hexToRgb(colors[0] || "#f5d76e");
  const secondary = hexToRgb(colors[1] || colors[0] || "#e67e22");
  const accent = hexToRgb(colors[2] || colors[1] || colors[0] || "#8e44ad");

  void loadEggAtlas().then(({ img, frame }) => {
    const tmp = document.createElement("canvas");
    tmp.width = frame.w;
    tmp.height = frame.h;
    const tctx = tmp.getContext("2d");
    if (!tctx) return;
    tctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);

    const imgData = tctx.getImageData(0, 0, frame.w, frame.h);
    const data = imgData.data;

    for (let y = 0; y < frame.h; y++) {
      for (let x = 0; x < frame.w; x++) {
        const i = (y * frame.w + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a < 20) continue;

        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        // Preserve dark pixel-art outlines (tinted slightly with accent)
        if (lum < 0.22) {
          const outline = shadeRgb(accent, 0.22);
          data[i] = outline[0];
          data[i + 1] = outline[1];
          data[i + 2] = outline[2];
          continue;
        }

        // Detect original green spots vs cream shell in PokéRogue's egg_0 sprite
        const isSpot = g > r + 14 || b > r + 14 || (lum < 0.62 && lum >= 0.22);

        let mapped: [number, number, number];
        if (isSpot) {
          // Spot regions receive secondary + accent shading
          const base = lum < 0.48 ? mixRgb(secondary, accent, 0.45) : secondary;
          mapped = shadeRgb(base, 0.72 + lum * 0.55);
        } else {
          // Shell regions receive primary + subtle highlight/accent shadow
          if (lum > 0.9) {
            mapped = mixRgb(primary, [255, 255, 255], 0.42);
          } else if (lum > 0.75) {
            mapped = primary;
          } else {
            mapped = mixRgb(shadeRgb(primary, 0.78), accent, 0.22);
          }
        }

        data[i] = mapped[0];
        data[i + 1] = mapped[1];
        data[i + 2] = mapped[2];
      }
    }

    tctx.putImageData(imgData, 0, 0);

    canvas.width = frame.w * scale;
    canvas.height = frame.h * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
  });

  return canvas;
}
