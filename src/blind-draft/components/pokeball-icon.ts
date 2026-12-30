import type { MedalTier } from "../types";
import { t } from "../i18n";

/**
 * Renders crisp, unsquashed 1:1 PokéRogue Poké Ball icons by cropping the exact 12x12 square
 * frames from ./images/pb.png (via ./images/pb.json: mb=198, pb=210, ub=234).
 */
const BALL_FRAME_Y: Record<Exclude<MedalTier, "EMPTY">, number> = {
  MASTER_BALL: 198,
  POKE_BALL: 210,
  HYPER_BALL: 234,
};

let pbSheetPromise: Promise<HTMLImageElement> | null = null;

function loadPbSheet(): Promise<HTMLImageElement> {
  if (pbSheetPromise) return pbSheetPromise;
  pbSheetPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.src = "./images/pb.png";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load pb.png"));
  });
  return pbSheetPromise;
}

export function getMedalLabel(tier: MedalTier): string {
  switch (tier) {
    case "MASTER_BALL":
      return t("masterBall");
    case "HYPER_BALL":
      return t("hyperBall");
    case "POKE_BALL":
      return t("pokeBall");
    default:
      return t("emptyBall");
  }
}

export function createPokeballIcon(tier: MedalTier, size = 36): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.className = `bd-ball-icon bd-ball-${tier.toLowerCase()}`;
  wrapper.style.width = `${size}px`;
  wrapper.style.height = `${size}px`;
  wrapper.title = getMedalLabel(tier);

  if (tier === "EMPTY") {
    wrapper.innerHTML = `
      <svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-label="${getMedalLabel(tier)}">
        <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" stroke-dasharray="3 2" />
        <line x1="3" y1="12" x2="8.8" y2="12" stroke="rgba(255,255,255,0.28)" stroke-width="2" />
        <line x1="15.2" y1="12" x2="21" y2="12" stroke="rgba(255,255,255,0.28)" stroke-width="2" />
        <circle cx="12" cy="12" r="3" fill="none" stroke="rgba(255,255,255,0.38)" stroke-width="2" />
      </svg>
    `;
    return wrapper;
  }

  // Integer pixel scale of the 12x12 PokéRogue ball frame so pixels are 100% square and crisp
  const scale = Math.max(1, Math.round(size / 12));
  const px = 12 * scale;
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.className = "bd-pixel-img";
  wrapper.appendChild(canvas);

  const sy = BALL_FRAME_Y[tier];
  void loadPbSheet().then((sheet) => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(sheet, 0, sy, 12, 12, 0, 0, px, px);
  });

  return wrapper;
}
