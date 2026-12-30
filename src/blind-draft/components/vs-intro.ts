/**
 * Official Pokémon Gen 4 / Gen 5 Champion-style VS Cut-In Splash Animation.
 * Shows both front-facing trainer sprites (player M/F + opposing NPC trainer)
 * slamming in across a diagonal split-screen with pixel speedlines,
 * glowing energy seam, camera-shake VS crest impact, and split-wipe transition.
 */

import { getPlayerDisplayName, getPlayerIdentity, getTrainerDisplayName, t } from "../i18n";
import { playSfx } from "../audio-manager";
import type { TrainerInfo } from "../types";
import { createPokeballIcon } from "./pokeball-icon";

interface VsAtlasFrame {
  filename: string;
  frame: { x: number; y: number; w: number; h: number };
  spriteSourceSize?: { x: number; y: number; w: number; h: number };
  sourceSize?: { w: number; h: number };
}

interface LoadedTrainerAtlas {
  img: HTMLImageElement;
  frames: VsAtlasFrame[];
}

function normalizeAssetUrl(url: string): string {
  return url.startsWith("/") ? `.${url}` : url;
}

function parseAtlasFrames(data: any): VsAtlasFrame[] {
  let raw: any[] = [];
  if (Array.isArray(data?.textures?.[0]?.frames)) {
    raw = data.textures[0].frames;
  } else if (Array.isArray(data?.frames)) {
    raw = data.frames;
  } else if (data?.frames && typeof data.frames === "object") {
    raw = Object.entries(data.frames).map(([filename, val]) => ({
      filename,
      ...(val as Record<string, unknown>),
    }));
  }

  return raw
    .filter((f) => f && f.frame && typeof f.frame.w === "number" && typeof f.frame.h === "number")
    .map((f) => ({
      filename: String(f.filename ?? ""),
      frame: f.frame,
      spriteSourceSize: f.spriteSourceSize,
      sourceSize: f.sourceSize,
    }))
    .sort((a, b) => a.filename.localeCompare(b.filename));
}

const trainerAtlasCache = new Map<string, Promise<LoadedTrainerAtlas | null>>();

function loadTrainerAtlas(pngUrl: string, jsonUrl: string): Promise<LoadedTrainerAtlas | null> {
  const png = normalizeAssetUrl(pngUrl);
  const json = normalizeAssetUrl(jsonUrl);
  const cacheKey = `${png}|${json}`;
  const cached = trainerAtlasCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async (): Promise<LoadedTrainerAtlas | null> => {
    try {
      const [jsonRes, img] = await Promise.all([
        fetch(json).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error(`Failed to load ${png}`));
          el.src = png;
        }),
      ]);

      let frames = jsonRes ? parseAtlasFrames(jsonRes) : [];
      if (frames.length === 0) {
        frames = [
          {
            filename: "0001.png",
            frame: { x: 0, y: 0, w: img.width, h: img.height },
            sourceSize: { w: img.width, h: img.height },
          },
        ];
      }
      return { img, frames };
    } catch {
      trainerAtlasCache.delete(cacheKey);
      return null;
    }
  })();

  trainerAtlasCache.set(cacheKey, promise);
  return promise;
}

function computeVisibleBounds(
  img: HTMLImageElement,
  f: VsAtlasFrame
): { minX: number; maxX: number; minY: number; maxY: number } {
  const tmp = document.createElement("canvas");
  tmp.width = Math.max(1, f.frame.w);
  tmp.height = Math.max(1, f.frame.h);
  const tctx = tmp.getContext("2d", { willReadFrequently: true });
  if (!tctx) return { minX: 0, maxX: f.frame.w - 1, minY: 0, maxY: f.frame.h - 1 };
  tctx.drawImage(img, f.frame.x, f.frame.y, f.frame.w, f.frame.h, 0, 0, f.frame.w, f.frame.h);
  const data = tctx.getImageData(0, 0, f.frame.w, f.frame.h).data;

  let minX = f.frame.w;
  let maxX = -1;
  let minY = f.frame.h;
  let maxY = -1;
  for (let y = 0; y < f.frame.h; y++) {
    for (let x = 0; x < f.frame.w; x++) {
      if (data[(y * f.frame.w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { minX: 0, maxX: f.frame.w - 1, minY: 0, maxY: f.frame.h - 1 };
  }
  return { minX, maxX, minY, maxY };
}

function createTrainerVsCanvas(
  atlas: LoadedTrainerAtlas | null,
  canvasW: number,
  canvasH: number,
  animate: boolean
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  canvas.className = "bd-vs-trainer-canvas bd-pixel-img";

  if (!atlas || atlas.frames.length === 0) return canvas;

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  // Measure actual non-transparent silhouette of frame 0 so EVERY trainer scales to the exact same visual height!
  const refFrame = atlas.frames[0];
  const refOffX = refFrame.spriteSourceSize?.x ?? 0;
  const refOffY = refFrame.spriteSourceSize?.y ?? 0;
  const bounds = computeVisibleBounds(atlas.img, refFrame);

  const visW = Math.max(1, bounds.maxX - bounds.minX + 1);
  const visH = Math.max(1, bounds.maxY - bounds.minY + 1);
  const visCenterXInSrc = refOffX + (bounds.minX + bounds.maxX + 1) / 2;
  const visFootYInSrc = refOffY + bounds.maxY + 1;

  const targetH = Math.round(canvasH * 0.78);
  const targetMaxW = Math.round(canvasW * 0.88);
  const scale = Math.max(1.1, Math.min(4.2, Math.min(targetH / visH, targetMaxW / visW)));

  const baseX = Math.round(canvasW / 2 - visCenterXInSrc * scale);
  const baseY = Math.round(canvasH - 6 - visFootYInSrc * scale);

  const drawFrame = (f: VsAtlasFrame) => {
    const offX = f.spriteSourceSize?.x ?? 0;
    const offY = f.spriteSourceSize?.y ?? 0;

    const dx = Math.round(baseX + offX * scale);
    const dy = Math.round(baseY + offY * scale);
    const dw = Math.round(f.frame.w * scale);
    const dh = Math.round(f.frame.h * scale);

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.drawImage(atlas.img, f.frame.x, f.frame.y, f.frame.w, f.frame.h, dx, dy, dw, dh);
  };

  let idx = 0;
  drawFrame(atlas.frames[0]);

  if (animate && atlas.frames.length > 1) {
    const timer = window.setInterval(() => {
      if (!canvas.isConnected) {
        window.clearInterval(timer);
        return;
      }
      idx = (idx + 1) % atlas.frames.length;
      drawFrame(atlas.frames[idx]);
    }, 85);
  }

  return canvas;
}

export interface PlayVsIntroOptions {
  stageWrap: HTMLElement;
  enemyTrainer: TrainerInfo;
  playerTeamCount: number;
  enemyTeamCount: number;
  isCancelled: () => boolean;
}

/**
 * Plays a full-stage Champion-style VS cut-in overlay before battle starts.
 * Resolves cleanly once the split-wipe transition reveals the arena.
 */
export async function playVsIntro(opts: PlayVsIntroOptions): Promise<void> {
  const { stageWrap, enemyTrainer, playerTeamCount, enemyTeamCount, isCancelled } = opts;
  if (isCancelled()) return;

  const identity = getPlayerIdentity();
  const playerPng = identity.avatarPng || "./images/trainer/player_m.png";
  const playerJson = identity.avatarJson || "./images/trainer/player_m.json";

  // Preload both front-facing trainer sprites before starting the slam-in (with short timeout)
  const loadBoth = Promise.all([
    loadTrainerAtlas(playerPng, playerJson),
    loadTrainerAtlas(enemyTrainer.spritePng, enemyTrainer.spriteJson),
  ]);
  const [playerAtlas, enemyAtlas] = await Promise.race([
    loadBoth,
    new Promise<[LoadedTrainerAtlas | null, LoadedTrainerAtlas | null]>((resolve) =>
      window.setTimeout(() => resolve([null, null]), 450)
    ),
  ]);

  if (isCancelled()) return;

  const overlay = document.createElement("div");
  overlay.className = "bd-vs-overlay";

  // Left half (Player — Cobalt / Cyan)
  const leftSide = document.createElement("div");
  leftSide.className = "bd-vs-half bd-vs-half-left";
  leftSide.innerHTML = `
    <div class="bd-vs-speedlines bd-vs-speedlines-left"></div>
    <div class="bd-vs-halftone"></div>
  `;

  const leftSpriteWrap = document.createElement("div");
  leftSpriteWrap.className = "bd-vs-sprite-wrap bd-vs-sprite-left";
  const leftEcho = createTrainerVsCanvas(playerAtlas, 240, 248, false);
  leftEcho.classList.add("bd-vs-trainer-echo");
  const leftMain = createTrainerVsCanvas(playerAtlas, 240, 248, true);
  leftSpriteWrap.appendChild(leftEcho);
  leftSpriteWrap.appendChild(leftMain);
  leftSide.appendChild(leftSpriteWrap);

  const leftBanner = document.createElement("div");
  leftBanner.className = "bd-vs-nameplate bd-vs-nameplate-left";
  const leftBalls = document.createElement("div");
  leftBalls.className = "bd-vs-balls";
  for (let i = 0; i < playerTeamCount; i++) {
    leftBalls.appendChild(createPokeballIcon("POKE_BALL", 14));
  }
  const leftName = document.createElement("span");
  leftName.className = "bd-vs-name-txt";
  leftName.textContent = getPlayerDisplayName().toUpperCase();
  leftBanner.appendChild(leftName);
  leftBanner.appendChild(leftBalls);
  leftSide.appendChild(leftBanner);

  // Right half (Opponent — Crimson / Gold)
  const rightSide = document.createElement("div");
  rightSide.className = "bd-vs-half bd-vs-half-right";
  rightSide.innerHTML = `
    <div class="bd-vs-speedlines bd-vs-speedlines-right"></div>
    <div class="bd-vs-halftone"></div>
  `;

  const rightSpriteWrap = document.createElement("div");
  rightSpriteWrap.className = "bd-vs-sprite-wrap bd-vs-sprite-right";
  const rightEcho = createTrainerVsCanvas(enemyAtlas, 240, 248, false);
  rightEcho.classList.add("bd-vs-trainer-echo");
  const rightMain = createTrainerVsCanvas(enemyAtlas, 240, 248, true);
  rightSpriteWrap.appendChild(rightEcho);
  rightSpriteWrap.appendChild(rightMain);
  rightSide.appendChild(rightSpriteWrap);

  const rightBanner = document.createElement("div");
  rightBanner.className = "bd-vs-nameplate bd-vs-nameplate-right";
  const rightBalls = document.createElement("div");
  rightBalls.className = "bd-vs-balls";
  for (let i = 0; i < enemyTeamCount; i++) {
    rightBalls.appendChild(createPokeballIcon("POKE_BALL", 14));
  }
  const rightName = document.createElement("span");
  rightName.className = "bd-vs-name-txt";
  rightName.textContent = getTrainerDisplayName(enemyTrainer).toUpperCase();
  rightBanner.appendChild(rightBalls);
  rightBanner.appendChild(rightName);
  rightSide.appendChild(rightBanner);

  // Diagonal glowing lightning seam
  const seam = document.createElement("div");
  seam.className = "bd-vs-seam";

  // Top & Bottom Cinema Letterbox Bars
  const barTop = document.createElement("div");
  barTop.className = "bd-vs-letterbox bd-vs-letterbox-top";
  barTop.innerHTML = `<span class="bd-vs-bar-ticker">${t("vsChallengerTag")}</span>`;

  const barBot = document.createElement("div");
  barBot.className = "bd-vs-letterbox bd-vs-letterbox-bot";

  // Center Iconic VS Emblem + Radial Burst
  const emblem = document.createElement("div");
  emblem.className = "bd-vs-emblem";
  emblem.innerHTML = `
    <div class="bd-vs-burst"></div>
    <div class="bd-vs-diamond"></div>
    <div class="bd-vs-letters">
      <span class="bd-vs-v">V</span><span class="bd-vs-s">S</span>
    </div>
  `;

  // Impact & Exit white flash layer
  const flash = document.createElement("div");
  flash.className = "bd-vs-flash";

  overlay.appendChild(leftSide);
  overlay.appendChild(rightSide);
  overlay.appendChild(seam);
  overlay.appendChild(barTop);
  overlay.appendChild(barBot);
  overlay.appendChild(emblem);
  overlay.appendChild(flash);

  stageWrap.appendChild(overlay);
  playSfx("mega");

  await new Promise<void>((resolve) => {
    let finished = false;
    const timers: number[] = [];

    const finish = () => {
      if (finished) return;
      finished = true;
      for (const id of timers) window.clearTimeout(id);
      overlay.remove();
      resolve();
    };

    overlay.addEventListener("click", finish, { once: true });

    // Impact clash when the VS crest slams down (~280ms)
    timers.push(
      window.setTimeout(() => {
        if (isCancelled() || finished) {
          finish();
          return;
        }
        playSfx("hit_super");
        overlay.classList.add("bd-vs-impact");
      }, 280)
    );

    // Split-wipe exit reveal (~1850ms)
    timers.push(
      window.setTimeout(() => {
        if (isCancelled() || finished) {
          finish();
          return;
        }
        playSfx("pb_throw");
        overlay.classList.add("bd-vs-exit");
      }, 1850)
    );

    // Remove overlay right after wipe completes (~2230ms)
    timers.push(
      window.setTimeout(() => {
        finish();
      }, 2230)
    );
  });
}

export interface PlayBattleOutcomeOptions {
  stageWrap: HTMLElement;
  won: boolean;
  isPvp?: boolean;
  enemyTrainer: TrainerInfo;
  playerTeamCount: number;
  playerAliveCount: number;
  enemyTeamCount: number;
  enemyAliveCount: number;
  isCancelled: () => boolean;
  onRevealBehind?: () => void;
}

/**
 * Plays a full-stage Champion-style Victory / Defeat cut-in splash animation
 * mirroring the Gen 4/5 VS intro (diagonal split-screen, speedlines, trainer sprites,
 * glowing seam, camera-shake title crest impact, and split-wipe reveal into the result card).
 */
export async function playBattleOutcomeSplash(opts: PlayBattleOutcomeOptions): Promise<void> {
  const {
    stageWrap,
    won,
    isPvp = false,
    enemyTrainer,
    playerTeamCount,
    playerAliveCount,
    enemyTeamCount,
    enemyAliveCount,
    isCancelled,
    onRevealBehind,
  } = opts;
  if (isCancelled()) return;

  const identity = getPlayerIdentity();
  const playerPng = identity.avatarPng || "./images/trainer/player_m.png";
  const playerJson = identity.avatarJson || "./images/trainer/player_m.json";

  const loadBoth = Promise.all([
    loadTrainerAtlas(playerPng, playerJson),
    loadTrainerAtlas(enemyTrainer.spritePng, enemyTrainer.spriteJson),
  ]);
  const [playerAtlas, enemyAtlas] = await Promise.race([
    loadBoth,
    new Promise<[LoadedTrainerAtlas | null, LoadedTrainerAtlas | null]>((resolve) =>
      window.setTimeout(() => resolve([null, null]), 450)
    ),
  ]);

  if (isCancelled()) return;

  const overlay = document.createElement("div");
  overlay.className = `bd-vs-overlay bd-outcome-overlay ${won ? "bd-outcome-win" : "bd-outcome-lose"}`;

  const buildBalls = (total: number, alive: number): HTMLDivElement => {
    const wrap = document.createElement("div");
    wrap.className = "bd-vs-balls";
    const clampedAlive = Math.max(0, Math.min(total, alive));
    for (let i = 0; i < total; i++) {
      const ball = createPokeballIcon("POKE_BALL", 14);
      if (i >= clampedAlive) {
        ball.classList.add("bd-vs-ball-ko");
      }
      wrap.appendChild(ball);
    }
    return wrap;
  };

  // Left half (Player)
  const leftSide = document.createElement("div");
  leftSide.className = "bd-vs-half bd-vs-half-left";
  leftSide.innerHTML = `
    <div class="bd-vs-speedlines bd-vs-speedlines-left"></div>
    <div class="bd-vs-halftone"></div>
  `;

  const leftSpriteWrap = document.createElement("div");
  leftSpriteWrap.className = `bd-vs-sprite-wrap bd-vs-sprite-left ${
    won ? "bd-outcome-sprite-winner" : "bd-outcome-sprite-defeated"
  }`;
  const leftEcho = createTrainerVsCanvas(playerAtlas, 240, 248, false);
  leftEcho.classList.add("bd-vs-trainer-echo");
  const leftMain = createTrainerVsCanvas(playerAtlas, 240, 248, won);
  leftSpriteWrap.appendChild(leftEcho);
  leftSpriteWrap.appendChild(leftMain);
  leftSide.appendChild(leftSpriteWrap);

  const leftBanner = document.createElement("div");
  leftBanner.className = `bd-vs-nameplate bd-vs-nameplate-left ${
    won ? "bd-outcome-plate-winner" : "bd-outcome-plate-defeated"
  }`;
  const leftName = document.createElement("span");
  leftName.className = "bd-vs-name-txt";
  leftName.textContent = getPlayerDisplayName().toUpperCase();
  leftBanner.appendChild(leftName);
  leftBanner.appendChild(buildBalls(playerTeamCount, playerAliveCount));
  leftSide.appendChild(leftBanner);

  // Right half (Opponent)
  const rightSide = document.createElement("div");
  rightSide.className = "bd-vs-half bd-vs-half-right";
  rightSide.innerHTML = `
    <div class="bd-vs-speedlines bd-vs-speedlines-right"></div>
    <div class="bd-vs-halftone"></div>
  `;

  const rightSpriteWrap = document.createElement("div");
  rightSpriteWrap.className = `bd-vs-sprite-wrap bd-vs-sprite-right ${
    won ? "bd-outcome-sprite-defeated" : "bd-outcome-sprite-winner"
  }`;
  const rightEcho = createTrainerVsCanvas(enemyAtlas, 240, 248, false);
  rightEcho.classList.add("bd-vs-trainer-echo");
  const rightMain = createTrainerVsCanvas(enemyAtlas, 240, 248, !won);
  rightSpriteWrap.appendChild(rightEcho);
  rightSpriteWrap.appendChild(rightMain);
  rightSide.appendChild(rightSpriteWrap);

  const rightBanner = document.createElement("div");
  rightBanner.className = `bd-vs-nameplate bd-vs-nameplate-right ${
    won ? "bd-outcome-plate-defeated" : "bd-outcome-plate-winner"
  }`;
  const rightName = document.createElement("span");
  rightName.className = "bd-vs-name-txt";
  rightName.textContent = getTrainerDisplayName(enemyTrainer).toUpperCase();
  rightBanner.appendChild(buildBalls(enemyTeamCount, enemyAliveCount));
  rightBanner.appendChild(rightName);
  rightSide.appendChild(rightBanner);

  // Diagonal glowing energy seam
  const seam = document.createElement("div");
  seam.className = "bd-vs-seam";

  // Top & Bottom Cinema Letterbox Bars
  const barTop = document.createElement("div");
  barTop.className = "bd-vs-letterbox bd-vs-letterbox-top";
  const topTag = won
    ? isPvp
      ? t("vsPvpVictoryTag")
      : t("vsVictoryTag")
    : isPvp
      ? t("vsPvpDefeatTag")
      : t("vsDefeatTag");
  barTop.innerHTML = `<span class="bd-vs-bar-ticker">${topTag}</span>`;

  const barBot = document.createElement("div");
  barBot.className = "bd-vs-letterbox bd-vs-letterbox-bot";

  // Center Iconic Victory / Defeat Crest + Radial Burst
  const emblem = document.createElement("div");
  emblem.className = "bd-vs-emblem bd-outcome-emblem";
  const titleText = won ? t("victory") : t("defeat");
  emblem.innerHTML = `
    <div class="bd-vs-burst bd-outcome-burst"></div>
    <div class="bd-vs-diamond bd-outcome-diamond"></div>
    <div class="bd-outcome-ribbon">
      <span class="bd-outcome-title">${titleText}</span>
    </div>
  `;

  // Impact & Exit flash layer
  const flash = document.createElement("div");
  flash.className = "bd-vs-flash";

  overlay.appendChild(leftSide);
  overlay.appendChild(rightSide);
  overlay.appendChild(seam);
  overlay.appendChild(barTop);
  overlay.appendChild(barBot);
  overlay.appendChild(emblem);
  overlay.appendChild(flash);

  stageWrap.appendChild(overlay);
  playSfx(won ? "tera" : "hit_super");

  await new Promise<void>((resolve) => {
    let finished = false;
    let revealed = false;
    const timers: number[] = [];

    const ensureRevealed = () => {
      if (revealed || isCancelled()) return;
      revealed = true;
      onRevealBehind?.();
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      for (const id of timers) window.clearTimeout(id);
      ensureRevealed();
      overlay.remove();
      resolve();
    };

    overlay.addEventListener("click", finish, { once: true });

    // Impact clash when the Victory/Defeat crest slams down (~280ms)
    timers.push(
      window.setTimeout(() => {
        if (isCancelled() || finished) {
          finish();
          return;
        }
        playSfx(won ? "victory" : "defeat");
        overlay.classList.add("bd-vs-impact");
        // Mount result card cleanly behind the opaque splash before the exit split-wipe
        ensureRevealed();
      }, 280)
    );

    // Split-wipe exit reveal (~1950ms) exposing the result modal behind
    timers.push(
      window.setTimeout(() => {
        if (isCancelled() || finished) {
          finish();
          return;
        }
        ensureRevealed();
        playSfx("pb_throw");
        overlay.classList.add("bd-vs-exit");
      }, 1950)
    );

    // Remove overlay right after wipe completes (~2330ms)
    timers.push(
      window.setTimeout(() => {
        finish();
      }, 2330)
    );
  });
}
