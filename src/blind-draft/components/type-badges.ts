/**
 * Authentic PokéRogue side type badges for active battle HUDs
 * (flush straight inner edge bonded to LEFT of player HUD plate / RIGHT of enemy HUD plate)
 * and crisp 40x30 mini pixel-art party icons.
 */

import { translateType, TYPE_COLORS } from "../i18n";

const TYPE_INDEX: Record<string, number> = {
  unknown: 0,
  bug: 1,
  dark: 2,
  dragon: 3,
  electric: 4,
  fairy: 5,
  fighting: 6,
  fire: 7,
  flying: 8,
  ghost: 9,
  grass: 10,
  ground: 11,
  ice: 12,
  normal: 13,
  poison: 14,
  psychic: 15,
  rock: 16,
  steel: 17,
  water: 18,
  stellar: 19,
};

const TYPE_SHEET_URL = "./images/ui/text_images/en/battle_ui/pbinfo_player_type.png";
let sheetPromise: Promise<HTMLImageElement | null> | null = null;
const glyphCache = new Map<string, HTMLCanvasElement>();

function loadTypeSheet(): Promise<HTMLImageElement | null> {
  if (!sheetPromise) {
    sheetPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = TYPE_SHEET_URL;
    });
  }
  return sheetPromise;
}

/**
 * Extracts and trims the pure white pixel-art type symbol from PokéRogue's
 * pbinfo_player_type.png (20x23 frames) and bakes a crisp 1px dark drop shadow
 * for high contrast on every type background.
 */
function extractTypeGlyph(img: HTMLImageElement, typeKey: string): HTMLCanvasElement {
  const cached = glyphCache.get(typeKey);
  if (cached) return cached;

  const idx = TYPE_INDEX[typeKey] ?? 0;
  const frameW = 20;
  const frameH = 23;
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = frameW;
  srcCanvas.height = frameH;
  const sctx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!sctx) return srcCanvas;

  sctx.imageSmoothingEnabled = false;
  sctx.drawImage(img, 0, idx * frameH, frameW, frameH, 0, 0, frameW, frameH);
  const data = sctx.getImageData(0, 0, frameW, frameH).data;

  let minX = frameW;
  let maxX = -1;
  let minY = frameH;
  let maxY = -1;
  const whiteMask: boolean[] = new Array(frameW * frameH).fill(false);

  for (let y = 0; y < frameH; y++) {
    for (let x = 0; x < frameW; x++) {
      const p = (y * frameW + x) * 4;
      if (data[p + 3] > 200 && data[p] > 235 && data[p + 1] > 235 && data[p + 2] > 235) {
        whiteMask[y * frameW + x] = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    glyphCache.set(typeKey, srcCanvas);
    return srcCanvas;
  }

  const gw = maxX - minX + 1;
  const gh = maxY - minY + 1;
  const out = document.createElement("canvas");
  out.width = gw + 1;
  out.height = gh + 1;
  const octx = out.getContext("2d");
  if (!octx) return out;

  // 1px dark shadow offset (+1, +1)
  octx.fillStyle = "rgba(13, 12, 20, 0.72)";
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (whiteMask[y * frameW + x]) {
        octx.fillRect(x - minX + 1, y - minY + 1, 1, 1);
      }
    }
  }

  // Crisp pure white foreground pixels
  octx.fillStyle = "#ffffff";
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (whiteMask[y * frameW + x]) {
        octx.fillRect(x - minX, y - minY, 1, 1);
      }
    }
  }

  glyphCache.set(typeKey, out);
  return out;
}

function createTypeGlyphCanvas(typeName: string, pixelScale: number): HTMLCanvasElement {
  const key = (typeName || "unknown").toLowerCase();
  const canvas = document.createElement("canvas");
  canvas.width = 12;
  canvas.height = 11;
  canvas.style.width = `${12 * pixelScale}px`;
  canvas.style.height = `${11 * pixelScale}px`;
  canvas.className = "bd-pixel-img bd-pr-type-glyph";

  void loadTypeSheet().then((img) => {
    if (!img) return;
    const glyph = extractTypeGlyph(img, key);
    canvas.width = glyph.width;
    canvas.height = glyph.height;
    canvas.style.width = `${glyph.width * pixelScale}px`;
    canvas.style.height = `${glyph.height * pixelScale}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, glyph.width, glyph.height);
    ctx.drawImage(glyph, 0, 0);
  });

  return canvas;
}

/**
 * Renders crisp, centered PokéRogue-style mono-type or dual-type side badges:
 * - Perfectly straight flush inner edge bonded to the info plate
 * - Smooth chamfered outer corners, high-contrast centered pixel type glyphs
 * - Mounted LEFT on player HUD, RIGHT on enemy HUD
 */
export function renderPokerogueSideTypes(
  container: HTMLElement,
  side: "player" | "enemy",
  types: string[]
): void {
  container.innerHTML = "";
  const valid = types.filter(Boolean).slice(0, 2);
  if (valid.length === 0) {
    container.className = "bd-pr-type-slot";
    return;
  }

  const isDual = valid.length === 2;
  container.className = `bd-pr-type-slot bd-pr-type-${side} ${
    isDual ? "bd-pr-type-dual" : "bd-pr-type-mono"
  }`;

  const pixelScale = 2;

  valid.forEach((tp, idx) => {
    const seg = document.createElement("div");
    seg.className = `bd-pr-type-seg ${
      isDual ? (idx === 0 ? "bd-pr-type-top" : "bd-pr-type-bot") : "bd-pr-type-single"
    }`;
    const col = TYPE_COLORS[tp] ?? "#6f6982";
    seg.style.setProperty("--bd-type-col", col);
    seg.title = translateType(tp);
    seg.appendChild(createTypeGlyphCanvas(tp, pixelScale));
    container.appendChild(seg);
  });
}

export function getPokemonIconGen(id: number): number {
  if (id <= 151) return 1;
  if (id <= 251) return 2;
  if (id <= 386) return 3;
  if (id <= 493) return 4;
  if (id <= 649) return 5;
  if (id <= 721) return 6;
  if (id <= 809) return 7;
  if (id <= 905) return 8;
  return 9;
}

/**
 * Renders PokéRogue's official pixel-art move category icon (Physical / Special / Status)
 * cropped from ./images/categories.png (84x11 -> three 28x11 frames).
 */
export function renderMoveCategoryIconHtml(
  category: "Physical" | "Special" | "Status",
  label: string,
  size: "md" | "sm" = "md"
): string {
  const key = category.toLowerCase();
  const sizeCls = size === "sm" ? " bd-cat-icon-sm" : "";
  return `<span class="bd-cat-icon bd-cat-icon-${key}${sizeCls}" role="img" aria-label="${label}" title="${label}"></span>`;
}

export interface MiniPokemonIconForm {
  /** Optional form atlas PNG path (e.g. "/images/pokemon/445-mega-z.png" or "/images/pokemon/2658-ash.png"). */
  atlasPng?: string | null;
}

/**
 * Renders PokéRogue's crisp 40x30 mini pixel-art Pokémon party icon,
 * resolving form-specific Mega / Ash-Greninja mini icons when provided.
 */
export function createMiniPokemonIcon(
  pokemonId: number,
  alt: string,
  form?: MiniPokemonIconForm
): HTMLImageElement {
  const baseGen = getPokemonIconGen(pokemonId);
  const baseSrc = `./images/pokemon/icons/${baseGen}/${pokemonId}.png`;
  let src = baseSrc;

  if (form?.atlasPng) {
    const match = form.atlasPng.match(/\/([^/]+)\.png$/i);
    if (match) {
      const stem = match[1];
      // Ash-Greninja (2658-ash) is stored in icons/7/ in PokéRogue assets; Mega forms live in icons/{baseGen}/
      const iconGen = stem.startsWith("2658") ? 7 : baseGen;
      src = `./images/pokemon/icons/${iconGen}/${stem}.png`;
    }
  }

  const img = document.createElement("img");
  img.src = src;
  img.alt = alt;
  img.width = 40;
  img.height = 30;
  img.className = "bd-pixel-img bd-mini-pkmn-icon";
  if (src !== baseSrc) {
    img.onerror = () => {
      img.onerror = null;
      img.src = baseSrc;
    };
  }
  return img;
}
