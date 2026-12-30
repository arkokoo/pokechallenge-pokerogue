/**
 * Crisp pixel-art gimmick icons cropped from authentic PokéRogue assets:
 * - ./images/ui/button_tera.png (18x21 frames per Tera type)
 * - ./images/items/mega_bracelet.png (Mega Evolution icon)
 */

const TERA_FRAME_POS: Record<string, { x: number; y: number }> = {
  unknown: { x: 0, y: 0 },
  bug: { x: 18, y: 0 },
  dark: { x: 36, y: 0 },
  dragon: { x: 54, y: 0 },
  electric: { x: 72, y: 0 },
  fairy: { x: 0, y: 21 },
  fighting: { x: 18, y: 21 },
  fire: { x: 36, y: 21 },
  flying: { x: 54, y: 21 },
  ghost: { x: 72, y: 21 },
  grass: { x: 0, y: 42 },
  ground: { x: 18, y: 42 },
  ice: { x: 36, y: 42 },
  normal: { x: 54, y: 42 },
  poison: { x: 72, y: 42 },
  psychic: { x: 0, y: 63 },
  rock: { x: 18, y: 63 },
  steel: { x: 36, y: 63 },
  water: { x: 54, y: 63 },
  stellar: { x: 72, y: 63 },
};

let teraSheetPromise: Promise<HTMLImageElement | null> | null = null;

function loadTeraSheet(): Promise<HTMLImageElement | null> {
  if (!teraSheetPromise) {
    teraSheetPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = "./images/ui/button_tera.png";
    });
  }
  return teraSheetPromise;
}

export function createTeraCrystalIcon(teraType: string, heightPx = 22): HTMLCanvasElement {
  const frameW = 18;
  const frameH = 21;
  const widthPx = Math.round((frameW / frameH) * heightPx);
  const canvas = document.createElement("canvas");
  canvas.width = frameW;
  canvas.height = frameH;
  canvas.style.width = `${widthPx}px`;
  canvas.style.height = `${heightPx}px`;
  canvas.className = "bd-pixel-img bd-gimmick-icon";

  const key = (teraType || "unknown").toLowerCase();
  const pos = TERA_FRAME_POS[key] ?? TERA_FRAME_POS.unknown;

  void loadTeraSheet().then((img) => {
    if (!img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, frameW, frameH);
    ctx.drawImage(img, pos.x, pos.y, frameW, frameH, 0, 0, frameW, frameH);
  });

  return canvas;
}

export function createMegaBraceletIcon(sizePx = 22): HTMLImageElement {
  const img = document.createElement("img");
  img.src = "./images/items/mega_bracelet.png";
  img.alt = "Mega";
  img.width = sizePx;
  img.height = sizePx;
  img.className = "bd-pixel-img bd-gimmick-icon";
  return img;
}
