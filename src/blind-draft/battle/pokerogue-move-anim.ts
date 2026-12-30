import Phaser from "phaser";
import { isAudioMuted } from "../audio-manager";

/**
 * Authentic PokéRogue Move Animation Player.
 * Loads and plays PokéRogue's real /battle-anims/<move-kebab>.json animations,
 * 96x96 spritesheets from /images/battle_anims/<graphic>.png, background overlays,
 * and SFX from /audio/battle_anims/<sound>.
 */

const USER_FOCUS_X = 106;
const USER_FOCUS_Y = 148 - 32; // 116
const TARGET_FOCUS_X = 234;
const TARGET_FOCUS_Y = 84 - 32; // 52

const FRAME_TARGET_USER = 0;
const FRAME_TARGET_TARGET = 1;
const FRAME_TARGET_GRAPHIC = 2;

const FOCUS_TARGET = 1;
const FOCUS_USER = 2;
const FOCUS_USER_TARGET = 3;

interface RawAnimFrame {
  x?: number;
  y?: number;
  zoomX?: number;
  zoomY?: number;
  angle?: number;
  mirror?: boolean;
  visible?: boolean;
  blendType?: number;
  graphicFrame?: number;
  opacity?: number;
  target?: number;
  focus?: number;
  priority?: number;
}

interface RawTimedEvent {
  eventType: string;
  frameIndex: number;
  resourceName: string;
  volume?: number;
  pitch?: number;
  bgX?: number;
  bgY?: number;
  opacity?: number;
  duration?: number;
}

interface RawAnimConfig {
  id: number;
  graphic: string;
  frames: RawAnimFrame[][];
  frameTimedEvents?: Record<string, RawTimedEvent[]>;
}

const animJsonCache = new Map<string, Promise<RawAnimConfig[] | null>>();
const loadedTextures = new Set<string>();
const pendingTextureLoads = new Map<string, Promise<boolean>>();

function toKebabMove(moveNameEn: string): string {
  return moveNameEn
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function fetchMoveAnimJson(moveNameEn: string): Promise<RawAnimConfig[] | null> {
  const slug = toKebabMove(moveNameEn);
  const cached = animJsonCache.get(slug);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const res = await fetch(`./battle-anims/${encodeURIComponent(slug)}.json`);
      if (!res.ok) return null;
      const data = await res.json();
      if (Array.isArray(data)) return data as RawAnimConfig[];
      if (data && typeof data === "object" && Array.isArray(data.frames)) {
        return [data as RawAnimConfig];
      }
      return null;
    } catch {
      return null;
    }
  })();

  animJsonCache.set(slug, promise);
  return promise;
}

function loadSpritesheetOnDemand(
  scene: Phaser.Scene,
  key: string,
  url: string,
  frameWidth: number,
  frameHeight: number
): Promise<boolean> {
  if (scene.textures.exists(key) || loadedTextures.has(key)) {
    return Promise.resolve(scene.textures.exists(key));
  }
  const existing = pendingTextureLoads.get(key);
  if (existing) return existing;

  const promise = new Promise<boolean>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        if (!scene.textures.exists(key)) {
          scene.textures.addSpriteSheet(key, img, { frameWidth, frameHeight });
        }
        loadedTextures.add(key);
        resolve(true);
      } catch {
        resolve(false);
      } finally {
        pendingTextureLoads.delete(key);
      }
    };
    img.onerror = () => {
      pendingTextureLoads.delete(key);
      resolve(false);
    };
    img.src = url;
  });

  pendingTextureLoads.set(key, promise);
  return promise;
}

function loadImageOnDemand(
  scene: Phaser.Scene,
  key: string,
  url: string
): Promise<boolean> {
  if (scene.textures.exists(key)) return Promise.resolve(true);
  const existing = pendingTextureLoads.get(key);
  if (existing) return existing;

  const promise = new Promise<boolean>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        if (!scene.textures.exists(key)) {
          scene.textures.addImage(key, img);
        }
        resolve(true);
      } catch {
        resolve(false);
      } finally {
        pendingTextureLoads.delete(key);
      }
    };
    img.onerror = () => {
      pendingTextureLoads.delete(key);
      resolve(false);
    };
    img.src = url;
  });

  pendingTextureLoads.set(key, promise);
  return promise;
}

function playBattleSfx(resourceName: string, volume = 100, pitch = 100): void {
  if (!resourceName || isAudioMuted()) return;
  const tryPlay = (file: string, fallback?: string) => {
    const audio = new Audio(`./audio/battle_anims/${encodeURIComponent(file)}`);
    audio.volume = Math.max(0, Math.min(1, (volume / 100) * 0.42));
    if (pitch && pitch !== 100) {
      audio.playbackRate = Math.max(0.5, Math.min(2, pitch / 100));
    }
    audio.play().catch(() => {
      if (fallback) tryPlay(fallback);
    });
  };
  const alt = resourceName.endsWith(".wav")
    ? resourceName.replace(/\.wav$/i, ".m4a")
    : resourceName.endsWith(".m4a")
      ? resourceName.replace(/\.m4a$/i, ".wav")
      : `${resourceName}.m4a`;
  tryPlay(resourceName, alt);
}

function transformPoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
  px: number,
  py: number
): [number, number] {
  const dx1 = x2 - x1;
  const dy1 = y2 - y1;
  const tx = dx1 === 0 ? 0 : (px - x1) / dx1;
  const ty = dy1 === 0 ? 0 : (py - y1) / dy1;
  return [x3 + tx * (x4 - x3), y3 + ty * (y4 - y3)];
}

function isReversed(src1: number, src2: number, dst1: number, dst2: number): boolean {
  if (src1 === src2) return false;
  if (src1 < src2) return dst1 > dst2;
  return dst1 < dst2;
}

export interface PlayMoveAnimOptions {
  scene: Phaser.Scene;
  fieldContainer: Phaser.GameObjects.Container;
  moveNameEn: string;
  isEnemyAttacking: boolean;
  userSprite?: Phaser.GameObjects.Sprite | undefined;
  targetSprite?: Phaser.GameObjects.Sprite | undefined;
  userAnchor: { x: number; y: number };
  targetAnchor: { x: number; y: number };
  isDestroyed: () => boolean;
}

/**
 * Plays the real PokéRogue battle animation inside the 320×132 fieldContainer.
 * Falls back cleanly to PokéRogue's `tackle` animation if a move has no JSON.
 */
export async function playPokerogueMoveAnim(opts: PlayMoveAnimOptions): Promise<void> {
  const {
    scene,
    fieldContainer,
    moveNameEn,
    isEnemyAttacking,
    userSprite,
    targetSprite,
    userAnchor,
    targetAnchor,
    isDestroyed,
  } = opts;

  let animList = await fetchMoveAnimJson(moveNameEn);
  if (!animList || animList.length === 0) {
    animList = await fetchMoveAnimJson("tackle");
  }
  if (!animList || animList.length === 0 || isDestroyed()) return;

  const hasDedicatedOpp = animList.length > 1;
  const animConfig = hasDedicatedOpp && isEnemyAttacking ? animList[1] : animList[0];
  if (!animConfig || !Array.isArray(animConfig.frames) || animConfig.frames.length === 0) {
    return;
  }

  // In PokéRogue, when hasDedicatedOpp is true, oppAnim frames are authored with player/enemy swapped
  // (focus TARGET means player, USER means enemy) — otherwise transformPoint flips srcLine -> dstLine.
  const isOppAuthored = hasDedicatedOpp && isEnemyAttacking;

  const graphicKey = animConfig.graphic ? `ba_sheet_${animConfig.graphic}` : "";
  if (animConfig.graphic) {
    await loadSpritesheetOnDemand(
      scene,
      graphicKey,
      `./images/battle_anims/${encodeURIComponent(animConfig.graphic)}.png`,
      96,
      96
    );
  }

  // Preload any timed background overlay images (used by Surf, Earthquake, Psychic, etc.)
  const timedEventsMap = animConfig.frameTimedEvents ?? {};
  const bgKeys = new Map<string, string>();
  for (const events of Object.values(timedEventsMap)) {
    for (const ev of events) {
      if (
        (ev.eventType === "AnimTimedAddBgEvent" || ev.eventType === "AnimTimedUpdateBgEvent") &&
        ev.resourceName
      ) {
        const bgKey = `ba_bg_${ev.resourceName}`;
        bgKeys.set(ev.resourceName, bgKey);
        await loadImageOnDemand(
          scene,
          bgKey,
          `./images/battle_anims/${encodeURIComponent(ev.resourceName)}.png`
        );
      }
    }
  }

  if (isDestroyed()) return;

  const userOrigX = userSprite?.x ?? userAnchor.x;
  const userOrigY = userSprite?.y ?? userAnchor.y;
  const targetOrigX = targetSprite?.x ?? targetAnchor.x;
  const targetOrigY = targetSprite?.y ?? targetAnchor.y;

  const userHalfH = (userSprite?.displayHeight ?? 48) / 2;
  const targetHalfH = (targetSprite?.displayHeight ?? 48) / 2;

  // For single-config animations, srcLine is always player->enemy, dstLine is actual attacker->defender.
  // For dedicated opp animations, srcLine & dstLine match the authored enemy->player direction.
  const effUserX = isOppAuthored ? targetOrigX : userOrigX;
  const effUserY = isOppAuthored ? targetOrigY : userOrigY;
  const effUserHalfH = isOppAuthored ? targetHalfH : userHalfH;

  const effTargetX = isOppAuthored ? userOrigX : targetOrigX;
  const effTargetY = isOppAuthored ? userOrigY : targetOrigY;
  const effTargetHalfH = isOppAuthored ? userHalfH : targetHalfH;

  const srcLine: [number, number, number, number] = [
    USER_FOCUS_X,
    USER_FOCUS_Y,
    TARGET_FOCUS_X,
    TARGET_FOCUS_Y,
  ];
  const dstLine: [number, number, number, number] = [
    effUserX,
    effUserY - effUserHalfH,
    effTargetX,
    effTargetY - effTargetHalfH,
  ];

  const graphicSprites: Phaser.GameObjects.Sprite[] = [];
  let bgOverlay: Phaser.GameObjects.TileSprite | Phaser.GameObjects.Image | null = null;
  let bgScrollX = 0;
  let bgScrollY = 0;

  const hasSheet = Boolean(graphicKey && scene.textures.exists(graphicKey));
  const maxFrames = Math.min(animConfig.frames.length, 65);
  const frameDurationMs = 34;

  const cleanup = () => {
    for (const sp of graphicSprites) {
      if (sp && sp.active) sp.destroy();
    }
    graphicSprites.length = 0;
    if (bgOverlay && bgOverlay.active) {
      bgOverlay.destroy();
      bgOverlay = null;
    }
    if (userSprite && userSprite.active) {
      userSprite.setPosition(userOrigX, userOrigY);
      userSprite.setAlpha(1);
      userSprite.setAngle(0);
    }
    if (targetSprite && targetSprite.active) {
      targetSprite.setPosition(targetOrigX, targetOrigY);
      targetSprite.setAlpha(1);
      targetSprite.setAngle(0);
    }
  };

  try {
    for (let f = 0; f < maxFrames; f++) {
      if (isDestroyed()) break;

      const frameItems = animConfig.frames[f] ?? [];
      let gIdx = 0;

      // Trigger timed events on this frame (sound effects & animated battle backgrounds like Surf)
      const events = timedEventsMap[String(f)];
      if (Array.isArray(events)) {
        for (const ev of events) {
          if (ev.eventType === "AnimTimedSoundEvent" && ev.resourceName) {
            playBattleSfx(ev.resourceName, ev.volume ?? 100, ev.pitch ?? 100);
          } else if (ev.eventType === "AnimTimedAddBgEvent" && ev.resourceName) {
            const bgKey = bgKeys.get(ev.resourceName);
            if (bgKey && scene.textures.exists(bgKey)) {
              if (bgOverlay) bgOverlay.destroy();
              bgOverlay = scene.add
                .tileSprite(0, 0, 320, 132, bgKey)
                .setOrigin(0, 0)
                .setAlpha((ev.opacity ?? 180) / 255)
                .setDepth(14);
              fieldContainer.add(bgOverlay);
              bgScrollX = (ev.bgX ?? 0) * 0.25;
              bgScrollY = (ev.bgY ?? 0) * 0.25;
            }
          } else if (ev.eventType === "AnimTimedUpdateBgEvent" && bgOverlay) {
            if (ev.opacity !== undefined) {
              scene.tweens.add({
                targets: bgOverlay,
                alpha: ev.opacity / 255,
                duration: Math.max(100, (ev.duration ?? 6) * frameDurationMs),
              });
            }
            if (ev.bgX !== undefined) bgScrollX = ev.bgX * 0.25;
            if (ev.bgY !== undefined) bgScrollY = ev.bgY * 0.25;
          }
        }
      }

      if (bgOverlay && bgOverlay instanceof Phaser.GameObjects.TileSprite) {
        bgOverlay.tilePositionX += bgScrollX;
        bgOverlay.tilePositionY += bgScrollY;
      }

      for (const item of frameItems) {
        const targetType = item.target ?? FRAME_TARGET_GRAPHIC;
        const focus = item.focus ?? FOCUS_TARGET;
        let x = (item.x ?? 0) + 106;
        let y = (item.y ?? 0) + 116;
        let scaleX = ((item.zoomX ?? 100) / 100) * (item.mirror ? -1 : 1);
        const scaleY = (item.zoomY ?? 100) / 100;

        if (focus === FOCUS_TARGET) {
          x += effTargetX - TARGET_FOCUS_X;
          y += effTargetY - effTargetHalfH - TARGET_FOCUS_Y;
        } else if (focus === FOCUS_USER) {
          x += effUserX - USER_FOCUS_X;
          y += effUserY - effUserHalfH - USER_FOCUS_Y;
        } else if (focus === FOCUS_USER_TARGET) {
          const [tx, ty] = transformPoint(
            srcLine[0],
            srcLine[1],
            srcLine[2],
            srcLine[3],
            dstLine[0],
            dstLine[1],
            dstLine[2],
            dstLine[3],
            x,
            y
          );
          x = tx;
          y = ty;
          if (
            targetType === FRAME_TARGET_GRAPHIC &&
            isReversed(srcLine[0], srcLine[2], dstLine[0], dstLine[2])
          ) {
            scaleX *= -1;
          }
        }

        const angle = -(item.angle ?? 0);
        const alpha = (item.opacity ?? 255) / 255;
        const visible = item.visible !== false;

        if (targetType === FRAME_TARGET_GRAPHIC && hasSheet) {
          if (gIdx >= graphicSprites.length) {
            const sp = scene.add.sprite(0, 0, graphicKey, 0).setOrigin(0.5, 0.5).setDepth(18);
            fieldContainer.add(sp);
            graphicSprites.push(sp);
          }
          const sp = graphicSprites[gIdx++];
          const frameNum = Math.max(0, item.graphicFrame ?? 0);
          const totalFrames = sp.texture.frameTotal - 1;
          if (totalFrames > 0) {
            sp.setFrame(Math.min(frameNum, totalFrames - 1));
          }
          sp.setPosition(x, y);
          sp.setScale(scaleX, scaleY);
          sp.setAngle(angle);
          sp.setAlpha(alpha);
          sp.setVisible(visible);
          sp.setBlendMode(
            item.blendType === 1 ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL
          );
        } else if (targetType === FRAME_TARGET_USER) {
          const sp = isOppAuthored ? targetSprite : userSprite;
          const baseY = isOppAuthored ? targetOrigY : userOrigY;
          const halfH = isOppAuthored ? targetHalfH : userHalfH;
          if (sp && sp.active) {
            sp.setPosition(x, y + halfH);
            // Keep within reasonable arena bounds
            if (Math.abs(sp.y - baseY) > 65) sp.y = baseY;
            sp.setAngle(angle);
            sp.setAlpha(Math.max(0.2, alpha));
          }
        } else if (targetType === FRAME_TARGET_TARGET) {
          const sp = isOppAuthored ? userSprite : targetSprite;
          const baseY = isOppAuthored ? userOrigY : targetOrigY;
          const halfH = isOppAuthored ? userHalfH : targetHalfH;
          if (sp && sp.active) {
            sp.setPosition(x, y + halfH);
            if (Math.abs(sp.y - baseY) > 65) sp.y = baseY;
            sp.setAngle(angle);
            sp.setAlpha(Math.max(0.2, alpha));
          }
        }
      }

      // Hide unused graphic sprites from previous frames
      for (let i = gIdx; i < graphicSprites.length; i++) {
        graphicSprites[i].setVisible(false);
      }

      await new Promise<void>((resolve) => {
        scene.time.delayedCall(frameDurationMs, () => resolve());
      });
    }
  } finally {
    cleanup();
  }
}
