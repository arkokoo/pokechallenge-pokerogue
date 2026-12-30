import Phaser from "phaser";
import type { DraftRevealResponse, RevealedPokemon } from "../types";
import { beginBattleAttempt, recordBattleResult } from "../storage";
import {
  getLang,
  getMoveMeta,
  getPlayerDisplayName,
  getTrainerDisplayName,
  onLangChange,
  t,
  translateAbility,
  translateItem,
  translateMove,
  translateNature,
  translateStat,
  translateType,
  translateVolatile,
  TYPE_COLORS,
} from "../i18n";
import { createPokeballIcon } from "../components/pokeball-icon";
import { createMegaBraceletIcon, createTeraCrystalIcon } from "../components/gimmick-icons";
import {
  createMiniPokemonIcon,
  renderMoveCategoryIconHtml,
  renderPokerogueSideTypes,
} from "../components/type-badges";
import { playBattleOutcomeSplash, playVsIntro } from "../components/vs-intro";
import {
  playBattleBgmByFile,
  playBattleBgmForTrainer,
  playCryAudio,
  playSfx,
  stopBgm,
} from "../audio-manager";
import {
  ShowdownClientBridge,
  type ActiveEffectsSnapshot,
  type ActiveSlotId,
  type BattleRequestState,
  type FieldSlotKey,
  type HitEffectiveness,
  type RelativeSide,
} from "./showdown-client-bridge";
import {
  computeMoveEffectiveness,
  formatEffectivenessMultiplier,
  type EffectivenessTier,
} from "./type-effectiveness";
import { playPokerogueMoveAnim } from "./pokerogue-move-anim";

/**
 * Exact PokéRogue native 320×132 arena field coordinates (3x integer-scaled -> 960×396).
 * Ground battle discs in arena_a/arena_b sit at:
 *   - Player disc (arena_a): x=[44..163] (cx=104), standing surface y=[120..131]
 *   - Enemy disc  (arena_b): x=[152..279] (cx=216), standing surface y=[64..84] (rim bottom y=89)
 * Supports both Singles (1v1) and Doubles (2v2).
 */
const FIELD_SCALE = 3;

const SINGLES_POS: Record<FieldSlotKey, { x: number; y: number }> = {
  "player:a": { x: 104, y: 129 },
  "player:b": { x: 104, y: 129 },
  "enemy:a": { x: 216, y: 78 },
  "enemy:b": { x: 216, y: 78 },
};

const DOUBLES_POS: Record<FieldSlotKey, { x: number; y: number }> = {
  "player:a": { x: 80, y: 128 },
  "player:b": { x: 128, y: 131 },
  "enemy:a": { x: 192, y: 74 },
  "enemy:b": { x: 242, y: 80 },
};

class BlindDraftBattleScene extends Phaser.Scene {
  private reveal: DraftRevealResponse;
  private onSceneReady: () => void;
  private isDoubles: boolean;

  private fieldContainer!: Phaser.GameObjects.Container;
  private sprites = new Map<FieldSlotKey, Phaser.GameObjects.Sprite>();
  private shadows = new Map<FieldSlotKey, Phaser.GameObjects.Ellipse>();

  private pokemonByEnName = new Map<string, RevealedPokemon>();
  private megaActiveByKey = new Set<string>();
  private altActiveByKey = new Set<string>();
  private sceneCreated = false;
  private destroyed = false;

  constructor(reveal: DraftRevealResponse, onSceneReady: () => void) {
    super({ key: "BlindDraftBattleScene" });
    this.reveal = reveal;
    this.onSceneReady = onSceneReady;
    this.isDoubles = reveal.battleType === "doubles";

    for (const mon of [...reveal.playerTeam, ...reveal.enemyTeam]) {
      this.pokemonByEnName.set(mon.nameEn.toLowerCase(), mon);
      if (mon.altForme) {
        this.pokemonByEnName.set(mon.altForme.toLowerCase(), mon);
      }
      if (mon.id === 658) {
        this.pokemonByEnName.set("greninja-bond", mon);
        this.pokemonByEnName.set("greninja-ash", mon);
      }
    }
  }

  private getAnchor(side: RelativeSide, slot: ActiveSlotId): { x: number; y: number } {
    const key: FieldSlotKey = `${side}:${slot}`;
    return this.isDoubles ? DOUBLES_POS[key] : SINGLES_POS[key];
  }

  /**
   * Computes perspective-accurate scale for a Pokémon sprite on its battle disc,
   * automatically clamping tall sprites so heads/flames never clip above the top edge (y=3).
   */
  private computeSpriteScale(
    side: RelativeSide,
    anchorY: number,
    textureKey: string
  ): { scale: number; shadowW: number; shadowH: number } {
    const baseScale = this.isDoubles
      ? side === "enemy"
        ? 0.78
        : 0.82
      : side === "enemy"
        ? 0.88
        : 0.96;

    let frameW = 64;
    let effectiveH = 64;
    if (this.textures.exists(textureKey)) {
      const tex = this.textures.get(textureKey);
      const names = tex.getFrameNames().filter((n) => n !== "__BASE").sort();
      const firstFrame = names.length > 0 ? tex.get(names[0]) : tex.get("__BASE");
      if (firstFrame) {
        frameW = firstFrame.cutWidth || firstFrame.width || 64;
        const realH = firstFrame.realHeight || firstFrame.height || 64;
        const topTrim = firstFrame.y || 0;
        effectiveH = Math.max(24, realH - topTrim);
      }
    }

    const maxAllowedH = Math.max(36, anchorY - 3);
    const fitScale =
      effectiveH * baseScale > maxAllowedH
        ? Math.max(0.55, maxAllowedH / effectiveH)
        : baseScale;
    const scale = Math.min(baseScale, fitScale);
    const shadowW = Math.max(24, Math.min(56, Math.round(frameW * scale * 0.68)));
    const shadowH = Math.max(7, Math.round(shadowW * 0.27));
    return { scale, shadowW, shadowH };
  }

  private destroyShadow(key: FieldSlotKey): void {
    const prevShadow = this.shadows.get(key);
    if (prevShadow) {
      prevShadow.destroy();
      this.shadows.delete(key);
    }
  }

  preload(): void {
    const arena = this.reveal.arena || "grass";
    this.load.image("arena_bg", `./images/arenas/${arena}_bg.png`);
    this.load.image("arena_a", `./images/arenas/${arena}_a.png`);
    this.load.image("arena_b", `./images/arenas/${arena}_b.png`);
    this.load.atlas("pb_atlas", "./images/pb.png", "./images/pb.json");

    for (const mon of this.reveal.playerTeam) {
      this.load.atlas(
        `pkmn_back_${mon.id}`,
        `.${mon.assets.backAtlasPng}`,
        `.${mon.assets.backAtlasJson}`
      );
      if (mon.megaAssets) {
        this.load.atlas(
          `pkmn_mega_back_${mon.id}`,
          `.${mon.megaAssets.backAtlasPng}`,
          `.${mon.megaAssets.backAtlasJson}`
        );
      }
      if (mon.altAssets) {
        this.load.atlas(
          `pkmn_alt_back_${mon.id}`,
          `.${mon.altAssets.backAtlasPng}`,
          `.${mon.altAssets.backAtlasJson}`
        );
      }
    }
    for (const mon of this.reveal.enemyTeam) {
      this.load.atlas(
        `pkmn_front_${mon.id}`,
        `.${mon.assets.frontAtlasPng}`,
        `.${mon.assets.frontAtlasJson}`
      );
      if (mon.megaAssets) {
        this.load.atlas(
          `pkmn_mega_front_${mon.id}`,
          `.${mon.megaAssets.frontAtlasPng}`,
          `.${mon.megaAssets.frontAtlasJson}`
        );
      }
      if (mon.altAssets) {
        this.load.atlas(
          `pkmn_alt_front_${mon.id}`,
          `.${mon.altAssets.frontAtlasPng}`,
          `.${mon.altAssets.frontAtlasJson}`
        );
      }
    }
  }

  create(): void {
    this.fieldContainer = this.add.container(0, 0).setScale(FIELD_SCALE);

    const bg = this.add.image(0, 0, "arena_bg").setOrigin(0, 0);
    this.fieldContainer.add(bg);

    if (this.textures.exists("arena_b")) {
      const enemyBase = this.add.image(0, 0, "arena_b").setOrigin(0, 0);
      this.fieldContainer.add(enemyBase);
    }
    if (this.textures.exists("arena_a")) {
      const playerBase = this.add.image(0, 0, "arena_a").setOrigin(0, 0);
      this.fieldContainer.add(playerBase);
    }

    for (const mon of this.reveal.playerTeam) {
      this.registerIdleAnim(`pkmn_back_${mon.id}`);
      if (mon.megaAssets) this.registerIdleAnim(`pkmn_mega_back_${mon.id}`);
      if (mon.altAssets) this.registerIdleAnim(`pkmn_alt_back_${mon.id}`);
    }
    for (const mon of this.reveal.enemyTeam) {
      this.registerIdleAnim(`pkmn_front_${mon.id}`);
      if (mon.megaAssets) this.registerIdleAnim(`pkmn_mega_front_${mon.id}`);
      if (mon.altAssets) this.registerIdleAnim(`pkmn_alt_front_${mon.id}`);
    }

    this.sceneCreated = true;
    this.onSceneReady();
  }

  private registerIdleAnim(textureKey: string): void {
    if (!this.textures.exists(textureKey)) return;
    const animKey = `${textureKey}_idle`;
    if (this.anims.exists(animKey)) return;

    const frameNames = this.textures
      .get(textureKey)
      .getFrameNames()
      .filter((n) => n !== "__BASE")
      .sort();

    if (frameNames.length === 0) return;

    this.anims.create({
      key: animKey,
      frames: frameNames.map((frame) => ({ key: textureKey, frame })),
      frameRate: 12,
      repeat: -1,
    });
  }

  private wait(ms: number): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    return new Promise((resolve) => {
      this.time.delayedCall(ms, () => resolve());
    });
  }

  async animateSwitch(side: RelativeSide, slot: ActiveSlotId, speciesEn: string): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const baseName = speciesEn.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
    const mon =
      this.pokemonByEnName.get(speciesEn.toLowerCase()) ??
      this.pokemonByEnName.get(baseName.toLowerCase());
    if (!mon) return;

    const key: FieldSlotKey = `${side}:${slot}`;
    const anchor = this.getAnchor(side, slot);
    const isMegaNow =
      /-Mega/i.test(speciesEn) || this.megaActiveByKey.has(`${side}:${mon.id}`);
    const isAltNow =
      /-Ash$/i.test(speciesEn) || this.altActiveByKey.has(`${side}:${mon.id}`);
    const megaKey = side === "player" ? `pkmn_mega_back_${mon.id}` : `pkmn_mega_front_${mon.id}`;
    const altKey = side === "player" ? `pkmn_alt_back_${mon.id}` : `pkmn_alt_front_${mon.id}`;
    const baseKey = side === "player" ? `pkmn_back_${mon.id}` : `pkmn_front_${mon.id}`;
    const textureKey =
      isMegaNow && this.textures.exists(megaKey)
        ? megaKey
        : isAltNow && this.textures.exists(altKey)
          ? altKey
          : baseKey;
    if (!this.textures.exists(textureKey)) return;

    const prevSprite = this.sprites.get(key);
    const prevShadow = this.shadows.get(key);
    if (prevSprite && prevSprite.active && prevSprite.alpha > 0) {
      await new Promise<void>((resolve) => {
        const targets: Phaser.GameObjects.GameObject[] = [prevSprite];
        if (prevShadow && prevShadow.active) targets.push(prevShadow);
        this.tweens.add({
          targets,
          scale: 0.1,
          alpha: 0,
          duration: 160,
          ease: "Quad.easeIn",
          onComplete: () => {
            prevSprite.destroy();
            prevShadow?.destroy();
            resolve();
          },
        });
      });
    } else {
      prevSprite?.destroy();
      prevShadow?.destroy();
    }
    this.sprites.delete(key);
    this.shadows.delete(key);

    playSfx("pb_throw");

    const startX = side === "player" ? 32 : 288;
    const startY = side === "player" ? 105 : 42;
    const ballObj = this.textures.exists("pb_atlas")
      ? this.add.sprite(startX, startY, "pb_atlas", "pb").setScale(0.95).setDepth(12)
      : this.add.circle(startX, startY, 4, 0xe63946).setDepth(12);
    this.fieldContainer.add(ballObj);

    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: ballObj,
        x: anchor.x,
        y: anchor.y - 16,
        angle: side === "player" ? 540 : -540,
        duration: 240,
        ease: "Quad.easeOut",
        onComplete: () => {
          ballObj.destroy();
          resolve();
        },
      });
    });

    if (this.destroyed) return;

    playSfx("pb_rel");
    const flash = this.add.circle(anchor.x, anchor.y - 20, 6, 0xffffff, 0.9).setDepth(11);
    this.fieldContainer.add(flash);
    this.tweens.add({
      targets: flash,
      scale: 4,
      alpha: 0,
      duration: 220,
      ease: "Cubic.easeOut",
      onComplete: () => flash.destroy(),
    });

    playCryAudio(`.${mon.assets.cry}`, 0.3);

    const depth =
      side === "player" ? (slot === "a" ? 7 : 8) : slot === "a" ? 4 : 5;
    const { scale: targetScale, shadowW, shadowH } = this.computeSpriteScale(
      side,
      anchor.y,
      textureKey
    );

    const shadow = this.add
      .ellipse(anchor.x, anchor.y - 1, shadowW, shadowH, 0x07080b, 0.34)
      .setScale(0.1)
      .setAlpha(0)
      .setDepth(2);
    this.fieldContainer.add(shadow);
    this.shadows.set(key, shadow);

    const sprite = this.add
      .sprite(anchor.x, anchor.y, textureKey)
      .setOrigin(0.5, 1)
      .setScale(0.1)
      .setAlpha(0)
      .setDepth(depth);
    this.fieldContainer.add(sprite);

    if (this.anims.exists(`${textureKey}_idle`)) {
      sprite.play(`${textureKey}_idle`);
    }

    this.sprites.set(key, sprite);

    this.tweens.add({
      targets: shadow,
      scale: 1,
      alpha: 0.34,
      duration: 240,
      ease: "Back.easeOut",
    });

    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: sprite,
        scale: targetScale,
        alpha: 1,
        duration: 250,
        ease: "Back.easeOut",
        onComplete: () => resolve(),
      });
    });
    await this.wait(80);
  }

  async animateMegaEvo(side: RelativeSide, slot: ActiveSlotId, baseSpeciesEn: string): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const mon = this.pokemonByEnName.get(baseSpeciesEn.toLowerCase());
    if (!mon) return;
    this.megaActiveByKey.add(`${side}:${mon.id}`);

    const key: FieldSlotKey = `${side}:${slot}`;
    const anchor = this.getAnchor(side, slot);
    const sprite = this.sprites.get(key);

    playSfx("mega");
    const flash = this.add.circle(anchor.x, anchor.y - 22, 8, 0xf7c948, 0.95).setDepth(20);
    const ring = this.add.circle(anchor.x, anchor.y - 22, 12, 0xc77dff, 0.7).setDepth(19);
    this.fieldContainer.add([ring, flash]);

    this.tweens.add({
      targets: [flash, ring],
      scale: 5.5,
      alpha: 0,
      duration: 460,
      ease: "Cubic.easeOut",
      onComplete: () => {
        flash.destroy();
        ring.destroy();
      },
    });

    const megaKey = side === "player" ? `pkmn_mega_back_${mon.id}` : `pkmn_mega_front_${mon.id}`;
    if (sprite && sprite.active && this.textures.exists(megaKey)) {
      sprite.setTint(0xffffff);
      await this.wait(180);
      if (this.destroyed || !sprite.active) return;
      sprite.setTexture(megaKey);
      if (this.anims.exists(`${megaKey}_idle`)) {
        sprite.play(`${megaKey}_idle`);
      }
      sprite.clearTint();
      const { scale: baseScale, shadowW, shadowH } = this.computeSpriteScale(
        side,
        anchor.y,
        megaKey
      );
      sprite.setScale(baseScale);
      const sh = this.shadows.get(key);
      if (sh && sh.active) sh.setSize(shadowW, shadowH);
      this.tweens.add({
        targets: sprite,
        scale: baseScale * 1.14,
        duration: 140,
        yoyo: true,
        ease: "Back.easeOut",
      });
    }

    playCryAudio(`.${mon.assets.cry}`, 0.36, 0.92);
    await this.wait(300);
  }

  async animateFormeChange(
    side: RelativeSide,
    slot: ActiveSlotId,
    newSpeciesEn: string
  ): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const baseName = newSpeciesEn.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
    const mon =
      this.pokemonByEnName.get(newSpeciesEn.toLowerCase()) ??
      this.pokemonByEnName.get(baseName.toLowerCase());
    if (!mon) return;
    this.altActiveByKey.add(`${side}:${mon.id}`);

    const key: FieldSlotKey = `${side}:${slot}`;
    const anchor = this.getAnchor(side, slot);
    const sprite = this.sprites.get(key);

    playSfx("mega");
    const flash = this.add.circle(anchor.x, anchor.y - 22, 8, 0x38bdf8, 0.95).setDepth(20);
    const ring = this.add.circle(anchor.x, anchor.y - 22, 12, 0x1d4ed8, 0.7).setDepth(19);
    this.fieldContainer.add([ring, flash]);

    this.tweens.add({
      targets: [flash, ring],
      scale: 5.2,
      alpha: 0,
      duration: 440,
      ease: "Cubic.easeOut",
      onComplete: () => {
        flash.destroy();
        ring.destroy();
      },
    });

    const altKey = side === "player" ? `pkmn_alt_back_${mon.id}` : `pkmn_alt_front_${mon.id}`;
    if (sprite && sprite.active && this.textures.exists(altKey)) {
      sprite.setTint(0x60a5fa);
      await this.wait(170);
      if (this.destroyed || !sprite.active) return;
      sprite.setTexture(altKey);
      if (this.anims.exists(`${altKey}_idle`)) {
        sprite.play(`${altKey}_idle`);
      }
      sprite.clearTint();
      const { scale: baseScale, shadowW, shadowH } = this.computeSpriteScale(
        side,
        anchor.y,
        altKey
      );
      sprite.setScale(baseScale);
      const sh = this.shadows.get(key);
      if (sh && sh.active) sh.setSize(shadowW, shadowH);
      this.tweens.add({
        targets: sprite,
        scale: baseScale * 1.14,
        duration: 140,
        yoyo: true,
        ease: "Back.easeOut",
      });
    }

    playCryAudio(`.${mon.assets.cry}`, 0.36, 0.95);
    await this.wait(280);
  }

  async animateTerastallize(side: RelativeSide, slot: ActiveSlotId, teraType: string): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const key: FieldSlotKey = `${side}:${slot}`;
    const anchor = this.getAnchor(side, slot);
    const sprite = this.sprites.get(key);

    playSfx("tera");
    await playPokerogueMoveAnim({
      scene: this,
      fieldContainer: this.fieldContainer,
      moveNameEn: "common-terastallize",
      isEnemyAttacking: side === "enemy",
      userSprite: sprite,
      targetSprite: sprite,
      userAnchor: anchor,
      targetAnchor: anchor,
      isDestroyed: () => this.destroyed,
    });

    if (this.destroyed) return;
    const hexStr = (TYPE_COLORS[teraType] ?? "#64dfdf").replace("#", "");
    const tintColor = Number.parseInt(hexStr, 16);
    if (sprite && sprite.active && !Number.isNaN(tintColor)) {
      sprite.setTint(tintColor);
      await this.wait(220);
      if (sprite.active) sprite.clearTint();
    }
  }

  async animateMove(
    side: RelativeSide,
    slot: ActiveSlotId,
    moveNameEn: string,
    moveNameDisplay: string,
    targetSide: RelativeSide,
    targetSlot: ActiveSlotId
  ): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;

    const attacker = this.sprites.get(`${side}:${slot}`);
    const defender = this.sprites.get(`${targetSide}:${targetSlot}`);
    const userAnchor = this.getAnchor(side, slot);
    const targetAnchor = this.getAnchor(targetSide, targetSlot);

    const labelX = userAnchor.x * FIELD_SCALE;
    const labelY = Math.max(40, (userAnchor.y - 60) * FIELD_SCALE);
    const label = this.add
      .text(labelX, labelY, moveNameDisplay, {
        fontFamily: "emerald, pkmnems, monospace",
        fontSize: "24px",
        color: "#ffd166",
        stroke: "#0b1021",
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(30);

    this.tweens.add({
      targets: label,
      y: labelY - 22,
      alpha: 0,
      duration: 720,
      ease: "Cubic.easeOut",
      onComplete: () => label.destroy(),
    });

    await playPokerogueMoveAnim({
      scene: this,
      fieldContainer: this.fieldContainer,
      moveNameEn,
      isEnemyAttacking: side === "enemy",
      userSprite: attacker,
      targetSprite: defender,
      userAnchor,
      targetAnchor,
      isDestroyed: () => this.destroyed,
    });
  }

  async animateHit(
    side: RelativeSide,
    slot: ActiveSlotId,
    effectiveness: HitEffectiveness = "normal"
  ): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const sprite = this.sprites.get(`${side}:${slot}`);
    const anchor = this.getAnchor(side, slot);
    if (!sprite || !sprite.active) return;

    if (effectiveness === "super") playSfx("hit_super");
    else if (effectiveness === "resist") playSfx("hit_weak");
    else playSfx("hit_normal");

    sprite.setTint(effectiveness === "super" ? 0xff3b3b : 0xff6b6b);

    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: sprite,
        x: anchor.x + (effectiveness === "super" ? 7 : 5),
        duration: 45,
        yoyo: true,
        repeat: effectiveness === "super" ? 4 : 3,
        onComplete: () => {
          if (sprite.active) sprite.x = anchor.x;
          resolve();
        },
      });
      this.tweens.add({
        targets: sprite,
        alpha: 0.2,
        duration: 60,
        yoyo: true,
        repeat: 2,
        onComplete: () => {
          if (sprite.active) {
            sprite.clearTint();
            sprite.setAlpha(1);
          }
        },
      });
    });

    await this.wait(100);
  }

  async animateHeal(side: RelativeSide, slot: ActiveSlotId): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const anchor = this.getAnchor(side, slot);
    playSfx("heal");

    for (let i = 0; i < 6; i++) {
      const px = anchor.x + (Math.random() - 0.5) * 34;
      const py = anchor.y - 12 - Math.random() * 24;
      const dot = this.add.circle(px, py, 2.5, 0x2ec4b6, 0.95).setDepth(16);
      this.fieldContainer.add(dot);
      this.tweens.add({
        targets: dot,
        y: py - 22,
        alpha: 0,
        scale: 0.3,
        duration: 360,
        delay: i * 40,
        onComplete: () => dot.destroy(),
      });
    }
    await this.wait(280);
  }

  showFloatingCallout(
    side: RelativeSide,
    slot: ActiveSlotId,
    text: string,
    color = "#ffd166"
  ): void {
    if (this.destroyed || !this.sceneCreated) return;
    const anchor = this.getAnchor(side, slot);
    const x = anchor.x * FIELD_SCALE;
    const y = Math.max(44, (anchor.y - 54) * FIELD_SCALE);

    const txt = this.add
      .text(x, y, text, {
        fontFamily: "emerald, pkmnems, monospace",
        fontSize: "24px",
        color,
        stroke: "#0b1021",
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(32);

    this.tweens.add({
      targets: txt,
      y: y - 30,
      alpha: 0,
      duration: 850,
      ease: "Cubic.easeOut",
      onComplete: () => txt.destroy(),
    });
  }

  async animateFaint(side: RelativeSide, slot: ActiveSlotId): Promise<void> {
    if (this.destroyed || !this.sceneCreated) return;
    const key: FieldSlotKey = `${side}:${slot}`;
    const sprite = this.sprites.get(key);
    const shadow = this.shadows.get(key);
    if (!sprite || !sprite.active) {
      this.destroyShadow(key);
      return;
    }

    this.sprites.delete(key);
    this.shadows.delete(key);

    playSfx("faint");
    sprite.anims.pause();
    sprite.setTint(0xff4d5a);

    if (shadow && shadow.active) {
      this.tweens.add({
        targets: shadow,
        alpha: 0,
        scale: 0.2,
        duration: 380,
        onComplete: () => shadow.destroy(),
      });
    }

    await new Promise<void>((resolve) => {
      this.tweens.add({
        targets: sprite,
        y: sprite.y + 34,
        scaleY: 0.25,
        alpha: 0,
        duration: 460,
        ease: "Cubic.easeIn",
        onComplete: () => {
          sprite.destroy();
          resolve();
        },
      });
    });

    await this.wait(180);
  }

  markDestroyed(): void {
    this.destroyed = true;
  }
}

function hpColorClass(pct: number): string {
  if (pct <= 25) return "bd-hp-low";
  if (pct <= 55) return "bd-hp-mid";
  return "";
}

function renderEffectsBadges(container: HTMLElement, effects: ActiveEffectsSnapshot): void {
  container.innerHTML = "";

  if (effects.status && effects.status !== "FNT") {
    const st = document.createElement("span");
    st.className = `bd-status-chip bd-status-${effects.status.toLowerCase()}`;
    st.textContent = effects.status;
    container.appendChild(st);
  }

  for (const [stat, stage] of Object.entries(effects.boosts)) {
    if (!stage) continue;
    const chip = document.createElement("span");
    chip.className = `bd-stat-chip ${stage > 0 ? "bd-stat-up" : "bd-stat-down"}`;
    chip.textContent = `${translateStat(stat)} ${stage > 0 ? `+${stage}` : stage}`;
    container.appendChild(chip);
  }

  for (const vol of effects.volatiles) {
    const chip = document.createElement("span");
    chip.className = "bd-volatile-chip";
    chip.textContent = translateVolatile(vol);
    container.appendChild(chip);
  }
}

function needsTargetChoiceInDoubles(target: string): boolean {
  return (
    target === "normal" ||
    target === "any" ||
    target === "adjacentFoe" ||
    target === "adjacentAllyOrSelf"
  );
}

interface HudSlotRefs {
  root: HTMLElement;
  nameEl: HTMLElement;
  hpEl: HTMLElement;
  hpTextEl: HTMLElement;
  effectsEl: HTMLElement;
  typesEl: HTMLElement;
  metaEl: HTMLElement | null;
}

interface RevealedOpponentMon {
  baseNameEn: string;
  mon: RevealedPokemon | null;
  hpPercent: number;
  status: string;
  fainted: boolean;
  isMega: boolean;
  isAlt: boolean;
}

export function renderBattleScreen(
  container: HTMLElement,
  reveal: DraftRevealResponse,
  todayParis: string,
  onReturnHome: () => void,
  _onReplayDate: (date: string) => void,
  onPvpGameEnd?: (won: boolean) => void
): () => void {
  container.innerHTML = "";
  const isDoubles = reveal.battleType === "doubles";
  const isPvp = Boolean(reveal.isPvp);
  if (reveal.bgmTrack) {
    playBattleBgmByFile(reveal.bgmTrack);
  } else {
    playBattleBgmForTrainer(reveal.enemyTrainer.id);
  }

  const speciesMap = new Map<string, { fr: string; en: string }>();
  const playerMonByEn = new Map<string, RevealedPokemon>();
  const enemyMonByEn = new Map<string, RevealedPokemon>();
  const indexTeamMon = (map: Map<string, RevealedPokemon>, mon: RevealedPokemon) => {
    speciesMap.set(mon.nameEn.toLowerCase(), { fr: mon.nameFr, en: mon.nameEn });
    map.set(mon.nameEn.toLowerCase(), mon);
    if (mon.megaForme) {
      speciesMap.set(mon.megaForme.toLowerCase(), { fr: mon.nameFr, en: mon.nameEn });
      map.set(mon.megaForme.toLowerCase(), mon);
    }
    if (mon.altForme) {
      speciesMap.set(mon.altForme.toLowerCase(), { fr: mon.nameFr, en: mon.nameEn });
      map.set(mon.altForme.toLowerCase(), mon);
    }
    if (mon.id === 658) {
      speciesMap.set("greninja-bond", { fr: mon.nameFr, en: mon.nameEn });
      speciesMap.set("greninja-ash", { fr: mon.nameFr, en: mon.nameEn });
      map.set("greninja-bond", mon);
      map.set("greninja-ash", mon);
    }
  };
  for (const mon of reveal.playerTeam) indexTeamMon(playerMonByEn, mon);
  for (const mon of reveal.enemyTeam) indexTeamMon(enemyMonByEn, mon);
  const monByEn = new Map<string, RevealedPokemon>([...enemyMonByEn, ...playerMonByEn]);
  const displayMonName = (en: string) => {
    const base = en.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
    const entry =
      speciesMap.get(en.toLowerCase()) ?? speciesMap.get(base.toLowerCase());
    if (!entry) return en;
    return getLang() === "fr" ? entry.fr : entry.en;
  };

  const shell = document.createElement("div");
  shell.className = "bd-battle-shell";

  const viewportFrame = document.createElement("div");
  viewportFrame.className = "bd-gen5-viewport";

  const topBar = document.createElement("div");
  topBar.className = "bd-gen5-header";

  const trainerDisplayName = getTrainerDisplayName(reveal.enemyTrainer);

  const statusTitle = document.createElement("div");
  statusTitle.className = "bd-gen5-matchup";
  const bo3BadgeHtml =
    isPvp && reveal.bo3
      ? `<span class="bd-gen5-bo3-pill">${t("bo3GameLabel", { n: reveal.gameNumber ?? 1 })} (${
          reveal.scores?.[0] ?? 0
        }-${reveal.scores?.[1] ?? 0})</span>`
      : "";
  statusTitle.innerHTML = `
    <span class="bd-gen5-vs-badge">${isDoubles ? "2v2 VS" : "VS"}</span>
    <span class="bd-gen5-trainer-name" id="bd-battle-trainer-name">${trainerDisplayName}</span>
    ${bo3BadgeHtml}
    <span class="bd-gen5-status-pill" id="bd-battle-status">${
      isPvp ? t("waitingPvpStart") : t("connectingShowdown")
    }</span>
  `;

  // Opponent Revealed Team Roster (Poké Balls -> revealed mini Pokémon icons as sent out!)
  const oppRosterEl = document.createElement("div");
  oppRosterEl.className = "bd-opp-roster";
  oppRosterEl.setAttribute("aria-label", t("oppRosterLabel"));

  const headerRight = document.createElement("div");
  headerRight.className = "bd-gen5-header-right";

  // Live Battle Timer badge / activation button (PvP Duels)
  let timerPillEl: HTMLElement | null = null;
  let timerBtnEl: HTMLButtonElement | null = null;
  if (isPvp) {
    timerPillEl = document.createElement("span");
    timerPillEl.className = "bd-battle-timer-pill";
    timerPillEl.style.display = reveal.timerSeconds ? "inline-flex" : "none";
    timerPillEl.textContent = reveal.timerSeconds
      ? `${t("timerActiveLabel")}: ${reveal.timerSeconds}s`
      : "";
    headerRight.appendChild(timerPillEl);

    if (!reveal.timerSeconds) {
      timerBtnEl = document.createElement("button");
      timerBtnEl.type = "button";
      timerBtnEl.className = "bd-btn bd-btn-compact";
      timerBtnEl.textContent = t("activateTimerBtn");
      headerRight.appendChild(timerBtnEl);
    }
  }

  const forfeitBtn = document.createElement("button");
  forfeitBtn.type = "button";
  forfeitBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
  forfeitBtn.textContent = t("forfeit");

  headerRight.appendChild(oppRosterEl);
  headerRight.appendChild(forfeitBtn);

  topBar.appendChild(statusTitle);
  topBar.appendChild(headerRight);
  viewportFrame.appendChild(topBar);

  // Phaser Stage
  const stageWrap = document.createElement("div");
  stageWrap.className = `bd-battle-stage-wrap${isDoubles ? " bd-stage-doubles" : ""}`;

  const phaserMount = document.createElement("div");
  phaserMount.className = "bd-phaser-mount";
  phaserMount.style.width = "100%";
  phaserMount.style.height = "100%";
  stageWrap.appendChild(phaserMount);

  // Flex column HUD stacks so Doubles cards + MEGA/TERA/status/boost badges NEVER overlap!
  const enemyHudStack = document.createElement("div");
  enemyHudStack.className = `bd-pr-hud-stack bd-pr-hud-stack-enemy${
    isDoubles ? " bd-pr-hud-stack-doubles" : ""
  }`;
  stageWrap.appendChild(enemyHudStack);

  const playerHudStack = document.createElement("div");
  playerHudStack.className = `bd-pr-hud-stack bd-pr-hud-stack-player${
    isDoubles ? " bd-pr-hud-stack-doubles" : ""
  }`;
  stageWrap.appendChild(playerHudStack);

  const createHudPlate = (side: RelativeSide, slot: ActiveSlotId): HudSlotRefs => {
    const hud = document.createElement("div");
    hud.className = `bd-pr-hud bd-pr-hud-${side}${
      isDoubles ? ` bd-pr-hud-doubles bd-pr-hud-${side}-${slot}` : ""
    } bd-hud-hidden`;

    // No Poké Balls inside active Pokémon HUD plates (cleaner, sleeker, and gives room in Doubles!)
    if (side === "enemy") {
      hud.innerHTML = `
        <div class="bd-pr-hud-row bd-pr-hud-row-enemy">
          <div class="bd-pr-hud-plate">
            <div class="bd-pr-hud-top">
              <span class="bd-pr-hud-name" data-role="name">???</span>
              <span class="bd-pr-hud-lvl">${t("lvlShort")}${reveal.level}</span>
            </div>
            <div class="bd-pr-hp-strip">
              <span class="bd-pr-hp-tag">${t("hpUnit")}</span>
              <div class="bd-pr-hp-track">
                <div class="bd-hp-fill" data-role="hp" style="width:100%"></div>
                <span class="bd-hp-text" data-role="hp-text">100%</span>
              </div>
            </div>
            ${
              !isDoubles
                ? `<div class="bd-pr-hud-foot"><span class="bd-pr-trainer-tag" data-role="meta">${trainerDisplayName}</span></div>`
                : ""
            }
          </div>
          <div class="bd-pr-type-slot" data-role="types"></div>
        </div>
        <div class="bd-hud-effects" data-role="effects"></div>
      `;
      enemyHudStack.appendChild(hud);
    } else {
      hud.innerHTML = `
        <div class="bd-hud-effects bd-hud-effects-right" data-role="effects"></div>
        <div class="bd-pr-hud-row bd-pr-hud-row-player">
          <div class="bd-pr-type-slot" data-role="types"></div>
          <div class="bd-pr-hud-plate bd-pr-hud-plate-player">
            <div class="bd-pr-hud-top">
              <span class="bd-pr-hud-name" data-role="name">???</span>
              <span class="bd-pr-hud-lvl">${t("lvlShort")}${reveal.level}</span>
            </div>
            <div class="bd-pr-hp-strip">
              <span class="bd-pr-hp-tag">${t("hpUnit")}</span>
              <div class="bd-pr-hp-track">
                <div class="bd-hp-fill" data-role="hp" style="width:100%"></div>
                <span class="bd-hp-text" data-role="hp-text">100%</span>
              </div>
            </div>
            ${
              !isDoubles
                ? `<div class="bd-pr-hud-foot"><span class="bd-pr-trainer-tag" data-role="meta">${getPlayerDisplayName()}</span></div>`
                : ""
            }
          </div>
        </div>
      `;
      playerHudStack.appendChild(hud);
    }
    return {
      root: hud,
      nameEl: hud.querySelector<HTMLElement>('[data-role="name"]')!,
      hpEl: hud.querySelector<HTMLElement>('[data-role="hp"]')!,
      hpTextEl: hud.querySelector<HTMLElement>('[data-role="hp-text"]')!,
      effectsEl: hud.querySelector<HTMLElement>('[data-role="effects"]')!,
      typesEl: hud.querySelector<HTMLElement>('[data-role="types"]')!,
      metaEl: hud.querySelector<HTMLElement>('[data-role="meta"]'),
    };
  };

  const hudMap = new Map<FieldSlotKey, HudSlotRefs>();
  hudMap.set("enemy:a", createHudPlate("enemy", "a"));
  hudMap.set("player:a", createHudPlate("player", "a"));
  if (isDoubles) {
    hudMap.set("enemy:b", createHudPlate("enemy", "b"));
    hudMap.set("player:b", createHudPlate("player", "b"));
  }

  viewportFrame.appendChild(stageWrap);

  const narrationBar = document.createElement("div");
  narrationBar.className = "bd-gen5-textbox";
  narrationBar.innerHTML = `
    <span class="bd-gen5-caret">&gt;</span>
    <span class="bd-gen5-narration-text" id="bd-gen5-narration">${
      isPvp ? t("waitingPvpStart") : t("connectingShowdown")
    }</span>
  `;
  viewportFrame.appendChild(narrationBar);

  shell.appendChild(viewportFrame);

  // Lower Command Console + Battle Log
  const lower = document.createElement("div");
  lower.className = "bd-battle-lower";

  const controlsPanel = document.createElement("div");
  controlsPanel.className = "bd-controls-panel";
  controlsPanel.innerHTML = `
    <div class="bd-cmd-header">
      <div id="bd-controls-prompt" class="bd-cmd-prompt">${
        isPvp ? t("waitingPvpStart") : t("connectingShowdown")
      }</div>
      <div class="bd-gimmick-row" id="bd-gimmick-bar"></div>
    </div>
    <div class="bd-moves-grid" id="bd-moves-grid"></div>
    <div class="bd-party-section-head">${t("switchTitle")}</div>
    <div class="bd-switch-row${reveal.playerTeam.length > 3 ? " bd-switch-row-6" : ""}" id="bd-switch-row"></div>
  `;

  const logPanel = document.createElement("div");
  logPanel.className = "bd-log-panel";
  logPanel.innerHTML = `
    <div class="bd-log-header">
      <span>${t("battleLogTitle")}</span>
    </div>
    <div class="bd-log-list" id="bd-log-list"></div>
  `;

  lower.appendChild(controlsPanel);
  lower.appendChild(logPanel);
  shell.appendChild(lower);
  container.appendChild(shell);

  // DOM refs
  const trainerNameHeaderEl = statusTitle.querySelector<HTMLElement>("#bd-battle-trainer-name")!;
  const statusEl = statusTitle.querySelector<HTMLElement>("#bd-battle-status")!;
  const narrationEl = narrationBar.querySelector<HTMLElement>("#bd-gen5-narration")!;
  const promptEl = controlsPanel.querySelector<HTMLElement>("#bd-controls-prompt")!;
  const gimmickBarEl = controlsPanel.querySelector<HTMLElement>("#bd-gimmick-bar")!;
  const movesGridEl = controlsPanel.querySelector<HTMLElement>("#bd-moves-grid")!;
  const switchRowEl = controlsPanel.querySelector<HTMLElement>("#bd-switch-row")!;
  const logListEl = logPanel.querySelector<HTMLElement>("#bd-log-list")!;

  let cleaned = false;

  // Opponent Revealed Roster state (starts empty -> all Poké Balls!)
  const enemyTeamTotal = reveal.enemyTeam.length;
  const revealedOpponents: RevealedOpponentMon[] = [];
  let playerFaintedCount = 0;
  let enemyFaintedCount = 0;

  const renderOpponentRoster = () => {
    oppRosterEl.innerHTML = "";
    for (let i = 0; i < enemyTeamTotal; i++) {
      const entry = revealedOpponents[i];
      const slotEl = document.createElement("div");
      slotEl.className = `bd-opp-slot${entry ? " bd-opp-slot-revealed" : ""}${
        entry?.fainted ? " bd-opp-slot-fainted" : ""
      }`;

      if (!entry) {
        slotEl.appendChild(createPokeballIcon("POKE_BALL", 18));
        slotEl.title = t("unrevealedMon");
      } else {
        if (entry.mon) {
          const iconAtlasPng =
            entry.isMega && entry.mon.megaAssets?.frontAtlasPng
              ? entry.mon.megaAssets.frontAtlasPng
              : entry.isAlt && entry.mon.altAssets?.frontAtlasPng
                ? entry.mon.altAssets.frontAtlasPng
                : null;
          slotEl.appendChild(
            createMiniPokemonIcon(entry.mon.id, displayMonName(entry.baseNameEn), {
              atlasPng: iconAtlasPng,
            })
          );
        } else {
          slotEl.appendChild(createPokeballIcon("POKE_BALL", 18));
        }

        const miniBar = document.createElement("div");
        miniBar.className = "bd-opp-slot-hp";
        const miniFill = document.createElement("div");
        miniFill.className = `bd-hp-fill ${hpColorClass(entry.fainted ? 0 : entry.hpPercent)}`;
        miniFill.style.width = `${entry.fainted ? 0 : entry.hpPercent}%`;
        miniBar.appendChild(miniFill);
        slotEl.appendChild(miniBar);

        const dispName = displayMonName(entry.baseNameEn);
        const tt = document.createElement("div");
        tt.className = "bd-opp-slot-tooltip";
        const types =
          entry.isMega && entry.mon?.megaTypes?.length
            ? entry.mon.megaTypes
            : entry.mon?.types ?? [];
        tt.innerHTML = `
          <div class="bd-opp-tt-name">${dispName}</div>
          <div class="bd-opp-tt-types">
            ${types
              .map(
                (tp) =>
                  `<span class="bd-tt-type" style="background:${TYPE_COLORS[tp] ?? "#555"}">${translateType(tp)}</span>`
              )
              .join("")}
          </div>
          <div class="bd-opp-tt-hp">${entry.fainted ? "K.O." : `${entry.hpPercent}% ${t("hpUnit")}`}</div>
        `;
        slotEl.appendChild(tt);
      }

      oppRosterEl.appendChild(slotEl);
    }
  };
  renderOpponentRoster();

  const upsertRevealedOpponent = (
    speciesEn: string,
    patch: Partial<{
      hpPercent: number;
      status: string;
      fainted: boolean;
      isMega: boolean;
      isAlt: boolean;
    }>
  ) => {
    const baseNameEn = speciesEn.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
    const key = baseNameEn.toLowerCase();
    let entry = revealedOpponents.find((e) => e.baseNameEn.toLowerCase() === key);
    if (!entry) {
      entry = {
        baseNameEn,
        mon: enemyMonByEn.get(key) ?? monByEn.get(key) ?? null,
        hpPercent: patch.hpPercent ?? 100,
        status: patch.status ?? "",
        fainted: patch.fainted ?? false,
        isMega: patch.isMega ?? /-Mega/i.test(speciesEn),
        isAlt: patch.isAlt ?? /-Ash$/i.test(speciesEn),
      };
      if (revealedOpponents.length < enemyTeamTotal) {
        revealedOpponents.push(entry);
      }
    } else {
      if (patch.hpPercent !== undefined) entry.hpPercent = patch.hpPercent;
      if (patch.status !== undefined) entry.status = patch.status;
      if (patch.fainted !== undefined) entry.fainted = patch.fainted;
      if (patch.isMega !== undefined) entry.isMega = patch.isMega;
      if (patch.isAlt !== undefined) entry.isAlt = patch.isAlt;
    }
    renderOpponentRoster();
  };

  let animChain: Promise<void> = Promise.resolve();
  const enqueueAnim = (task: () => Promise<void> | void) => {
    animChain = animChain.then(async () => {
      if (cleaned) return;
      try {
        await task();
      } catch {
        // never break animation chain
      }
    });
  };

  const updateHpBar = (hud: HudSlotRefs, pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    hud.hpEl.style.width = `${clamped}%`;
    hud.hpEl.classList.remove("bd-hp-mid", "bd-hp-low");
    const cls = hpColorClass(clamped);
    if (cls) hud.hpEl.classList.add(cls);
    hud.hpTextEl.textContent = `${clamped}%`;
  };

  const appendLog = (text: string, kind: "normal" | "turn" | "ko" | "win" = "normal") => {
    const line = document.createElement("div");
    line.className = `bd-log-line${kind !== "normal" ? ` bd-log-${kind}` : ""}`;
    line.textContent = text;
    logListEl.appendChild(line);
    logListEl.scrollTop = logListEl.scrollHeight;
    if (kind !== "turn") {
      narrationEl.textContent = text;
    }
  };

  const setControlsDisabled = (disabled: boolean) => {
    controlsPanel.querySelectorAll("button").forEach((b) => {
      (b as HTMLButtonElement).disabled = disabled;
    });
  };

  const activeTeraBySide: Record<RelativeSide, { species: string; type: string } | null> = {
    player: null,
    enemy: null,
  };
  const activeMegaBySide: Record<RelativeSide, string | null> = {
    player: null,
    enemy: null,
  };
  const lastEffectsBySlot = new Map<FieldSlotKey, ActiveEffectsSnapshot>();
  const activeSpeciesBySlot = new Map<FieldSlotKey, string>();
  const slotAlive = new Map<FieldSlotKey, boolean>([
    ["player:a", false],
    ["player:b", false],
    ["enemy:a", false],
    ["enemy:b", false],
  ]);

  const getActiveTypesForSlot = (side: RelativeSide, slot: ActiveSlotId): string[] => {
    const curSp = (activeSpeciesBySlot.get(`${side}:${slot}`) || "").toLowerCase();
    const mon = monByEn.get(curSp);
    const isMegaNow = Boolean(
      activeMegaBySide[side] && curSp.startsWith(activeMegaBySide[side]!.toLowerCase())
    );
    const tera = activeTeraBySide[side];
    const isTeraNow = Boolean(tera && curSp === tera.species.toLowerCase());
    if (isTeraNow && tera) return [tera.type];
    if (isMegaNow && mon?.megaTypes?.length) return mon.megaTypes;
    return mon?.types ?? [];
  };

  const refreshSlotBadges = (side: RelativeSide, slot: ActiveSlotId) => {
    const key: FieldSlotKey = `${side}:${slot}`;
    const hud = hudMap.get(key);
    if (!hud) return;
    const eff = lastEffectsBySlot.get(key) ?? { status: "", boosts: {}, volatiles: [] };
    renderEffectsBadges(hud.effectsEl, eff);
    const curSp = (activeSpeciesBySlot.get(key) || "").toLowerCase();
    const isMegaNow = Boolean(
      activeMegaBySide[side] && curSp.startsWith(activeMegaBySide[side]!.toLowerCase())
    );
    if (isMegaNow) {
      const mChip = document.createElement("span");
      mChip.className = "bd-gimmick-hud-mega";
      mChip.textContent = "MEGA";
      hud.effectsEl.prepend(mChip);
    }
    const tera = activeTeraBySide[side];
    const isTeraNow = Boolean(tera && curSp === tera.species.toLowerCase());
    if (isTeraNow && tera) {
      const tChip = document.createElement("span");
      tChip.className = "bd-gimmick-hud-tera";
      tChip.style.backgroundColor = TYPE_COLORS[tera.type] ?? "#64dfdf";
      tChip.textContent = `TERA ${translateType(tera.type)}`;
      hud.effectsEl.prepend(tChip);
    }
    renderPokerogueSideTypes(hud.typesEl, side, getActiveTypesForSlot(side, slot));
  };

  // =========================================================================
  // Command Deck Renderer (handles Singles 1v1 & Doubles 2v2 with Targeting!)
  // =========================================================================
  let lastRequest: BattleRequestState | null = null;

  const renderRequestControls = (req: BattleRequestState) => {
    lastRequest = req;
    gimmickBarEl.innerHTML = "";
    movesGridEl.innerHTML = "";
    switchRowEl.innerHTML = "";

    if (req.wait) {
      promptEl.textContent = isPvp ? t("waitingPvpTurn") : t("waitingOpponent");
      return;
    }

    const isForceSwitch = req.forceSwitch.some(Boolean);
    const totalDecisionSlots = isForceSwitch ? req.forceSwitch.length : req.activeSlots.length;
    const chosenActions: (string | null)[] = new Array(Math.max(1, totalDecisionSlots)).fill(null);
    const autoPassedSlots = new Set<number>();
    const chosenSwitchTargets = new Map<number, number>(); // decisionIdx -> partySlot
    let gimmickUsedByIdx: number | null = null;

    const countRemainingBench = (): number => {
      const picked = new Set(chosenSwitchTargets.values());
      return req.party.filter((p) => !p.active && !p.fainted && !picked.has(p.slot)).length;
    };

    // Pre-fill non-required forceSwitch slots OR fainted/commanding active slots with "pass"
    if (isForceSwitch) {
      req.forceSwitch.forEach((must, idx) => {
        if (!must) {
          chosenActions[idx] = "pass";
          autoPassedSlots.add(idx);
        }
      });
    } else {
      req.activeSlots.forEach((act, idx) => {
        const partySlot = req.party[idx];
        const cannotAct =
          !act ||
          act.moves.length === 0 ||
          Boolean(partySlot?.fainted) ||
          Boolean(partySlot?.commanding);
        if (cannotAct) {
          chosenActions[idx] = "pass";
          autoPassedSlots.add(idx);
        }
      });
    }

    const autoPassExhaustedForceSwitches = () => {
      if (!isForceSwitch) return;
      if (countRemainingBench() > 0) return;
      for (let i = 0; i < chosenActions.length; i++) {
        if (chosenActions[i] === null) {
          chosenActions[i] = "pass";
          autoPassedSlots.add(i);
        }
      }
    };
    autoPassExhaustedForceSwitches();

    const findNextPendingIdx = (): number => {
      for (let i = 0; i < chosenActions.length; i++) {
        if (chosenActions[i] === null) return i;
      }
      return -1;
    };

    const submitIfDone = (renderStep: () => void) => {
      autoPassExhaustedForceSwitches();
      const next = findNextPendingIdx();
      if (next === -1) {
        setControlsDisabled(true);
        promptEl.textContent = isPvp ? t("waitingPvpTurn") : t("turnInProgress");
        bridge.chooseCombined(chosenActions.map((c) => c || "pass"));
      } else {
        renderStep();
      }
    };

    // Edge case: all slots auto-passed (e.g. 0 switchable bench Pokémon left)
    if (findNextPendingIdx() === -1) {
      setControlsDisabled(true);
      promptEl.textContent = isPvp ? t("waitingPvpTurn") : t("turnInProgress");
      bridge.chooseCombined(chosenActions.map((c) => c || "pass"));
      return;
    }

    let pendingTargetMove: {
      decisionIdx: number;
      moveSlot: number;
      moveNameDisplay: string;
      moveTarget: string;
      gimmick?: "mega" | "terastallize" | undefined;
    } | null = null;

    const renderStep = () => {
      gimmickBarEl.innerHTML = "";
      movesGridEl.innerHTML = "";
      switchRowEl.innerHTML = "";

      const decisionIdx = findNextPendingIdx();
      if (decisionIdx < 0) return;

      const activeMember = req.party[decisionIdx];
      const activeName = activeMember ? displayMonName(activeMember.speciesName) : `#${decisionIdx + 1}`;

      // Back button if revising slot 2 in Doubles (skip auto-passed fainted/non-switching slots)
      const prevIdx = (() => {
        for (let i = decisionIdx - 1; i >= 0; i--) {
          if (!autoPassedSlots.has(i)) return i;
        }
        return -1;
      })();

      if (pendingTargetMove) {
        const pm = pendingTargetMove;
        promptEl.textContent = t("chooseTargetPrompt", { move: pm.moveNameDisplay });

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "bd-btn bd-btn-compact";
        cancelBtn.textContent = t("backSlotBtn");
        cancelBtn.addEventListener("click", () => {
          playSfx("select");
          pendingTargetMove = null;
          renderStep();
        });
        gimmickBarEl.appendChild(cancelBtn);

        const targetOptions: { label: string; sub: string; loc: string; cls: string }[] = [];
        const foeA = activeSpeciesBySlot.get("enemy:a");
        const foeB = activeSpeciesBySlot.get("enemy:b");
        if (foeA && slotAlive.get("enemy:a")) {
          targetOptions.push({
            label: displayMonName(foeA),
            sub: `${t("targetEnemy")} 1`,
            loc: "+1",
            cls: "bd-target-foe",
          });
        }
        if (foeB && slotAlive.get("enemy:b")) {
          targetOptions.push({
            label: displayMonName(foeB),
            sub: `${t("targetEnemy")} 2`,
            loc: "+2",
            cls: "bd-target-foe",
          });
        }
        if (pm.moveTarget === "normal" || pm.moveTarget === "any" || pm.moveTarget === "adjacentAllyOrSelf") {
          const allySlotId: ActiveSlotId = pm.decisionIdx === 0 ? "b" : "a";
          const allyLoc = pm.decisionIdx === 0 ? "-2" : "-1";
          const allySp = activeSpeciesBySlot.get(`player:${allySlotId}`);
          if (allySp && slotAlive.get(`player:${allySlotId}`)) {
            targetOptions.push({
              label: displayMonName(allySp),
              sub: t("targetAlly"),
              loc: allyLoc,
              cls: "bd-target-ally",
            });
          }
        }

        // If only 1 valid target exists (e.g. only 1 foe left), still show it or pick cleanly
        for (const opt of targetOptions) {
          const tBtn = document.createElement("button");
          tBtn.type = "button";
          tBtn.className = `bd-btn bd-target-btn ${opt.cls}`;
          tBtn.innerHTML = `<span>${opt.label}</span><small>${opt.sub}</small>`;
          tBtn.addEventListener("click", () => {
            playSfx("select");
            const gimSuffix = pm.gimmick ? ` ${pm.gimmick}` : "";
            chosenActions[pm.decisionIdx] = `move ${pm.moveSlot} ${opt.loc}${gimSuffix}`;
            if (pm.gimmick) gimmickUsedByIdx = pm.decisionIdx;
            pendingTargetMove = null;
            submitIfDone(renderStep);
          });
          movesGridEl.appendChild(tBtn);
        }
        return;
      }

      const actionableIndices = chosenActions
        .map((_, idx) => idx)
        .filter((idx) => !autoPassedSlots.has(idx));
      const stepPos = Math.max(1, actionableIndices.indexOf(decisionIdx) + 1);

      if (isForceSwitch) {
        const totalBench = req.party.filter((p) => !p.active && !p.fainted).length;
        const maxSwitches = Math.min(actionableIndices.length, totalBench);
        promptEl.textContent =
          maxSwitches > 1
            ? `${t("forceSwitchPrompt")} (${stepPos}/${maxSwitches})`
            : t("forceSwitchPrompt");
      } else if (actionableIndices.length > 1) {
        promptEl.textContent = t("doublesSlotPrompt", {
          name: activeName,
          cur: stepPos,
          total: actionableIndices.length,
        });
      } else {
        promptEl.textContent = t("whatWillDo");
      }

      if (prevIdx >= 0) {
        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "bd-btn bd-btn-compact";
        backBtn.textContent = t("backSlotBtn");
        backBtn.addEventListener("click", () => {
          playSfx("select");
          chosenActions[prevIdx] = null;
          chosenSwitchTargets.delete(prevIdx);
          if (gimmickUsedByIdx === prevIdx) gimmickUsedByIdx = null;
          renderStep();
        });
        gimmickBarEl.appendChild(backBtn);
      }

      const activeSlotData = !isForceSwitch ? req.activeSlots[decisionIdx] : undefined;
      let armedGimmick: "mega" | "terastallize" | undefined;

      const canUseGimmickThisSlot = gimmickUsedByIdx === null;
      if (
        activeSlotData &&
        canUseGimmickThisSlot &&
        (activeSlotData.canMegaEvo || activeSlotData.canTerastallize)
      ) {
        let megaBtn: HTMLButtonElement | null = null;
        let teraBtn: HTMLButtonElement | null = null;
        const teraType = activeSlotData.canTerastallize;

        const syncGimmickButtons = () => {
          if (megaBtn) {
            megaBtn.classList.toggle("bd-gimmick-armed", armedGimmick === "mega");
            megaBtn.setAttribute("aria-pressed", String(armedGimmick === "mega"));
          }
          if (teraBtn) {
            teraBtn.classList.toggle("bd-gimmick-armed", armedGimmick === "terastallize");
            teraBtn.setAttribute("aria-pressed", String(armedGimmick === "terastallize"));
          }
        };

        if (activeSlotData.canMegaEvo) {
          const wrap = document.createElement("div");
          wrap.className = "bd-gimmick-btn-wrap";
          megaBtn = document.createElement("button");
          megaBtn.type = "button";
          megaBtn.className = "bd-gimmick-chip bd-gimmick-chip-mega";
          megaBtn.appendChild(createMegaBraceletIcon(20));
          const lbl = document.createElement("span");
          lbl.textContent = t("megaShort");
          megaBtn.appendChild(lbl);
          const tip = document.createElement("div");
          tip.className = "bd-gimmick-tooltip";
          tip.innerHTML = `<div class="bd-gimmick-tt-title">${t("megaBtn")}</div>`;
          megaBtn.addEventListener("click", () => {
            playSfx("select");
            armedGimmick = armedGimmick === "mega" ? undefined : "mega";
            syncGimmickButtons();
          });
          wrap.appendChild(megaBtn);
          wrap.appendChild(tip);
          gimmickBarEl.appendChild(wrap);
        }

        if (teraType) {
          const wrap = document.createElement("div");
          wrap.className = "bd-gimmick-btn-wrap";
          const teraColor = TYPE_COLORS[teraType] ?? "#64dfdf";
          const teraLabel = translateType(teraType);
          teraBtn = document.createElement("button");
          teraBtn.type = "button";
          teraBtn.className = "bd-gimmick-chip bd-gimmick-chip-tera";
          teraBtn.style.setProperty("--bd-tera-col", teraColor);
          teraBtn.appendChild(createTeraCrystalIcon(teraType, 20));
          const lbl = document.createElement("span");
          lbl.textContent = t("teraShort");
          teraBtn.appendChild(lbl);
          const tip = document.createElement("div");
          tip.className = "bd-gimmick-tooltip";
          tip.innerHTML = `
            <div class="bd-gimmick-tt-row">
              <span class="bd-gimmick-tt-title">${t("teraTooltipTitle")}</span>
              <span class="bd-tt-type" style="background:${teraColor}">${teraLabel}</span>
            </div>
          `;
          teraBtn.addEventListener("click", () => {
            playSfx("select");
            armedGimmick = armedGimmick === "terastallize" ? undefined : "terastallize";
            syncGimmickButtons();
          });
          wrap.appendChild(teraBtn);
          wrap.appendChild(tip);
          gimmickBarEl.appendChild(wrap);
        }

        syncGimmickButtons();
      }

      if (activeSlotData) {
        // In Singles we show effectiveness vs enemy:a; in Doubles against enemy:a (or hide if ambiguous)
        const enemyActiveTypes = !isDoubles ? getActiveTypesForSlot("enemy", "a") : [];
        const effMetaByTier: Record<EffectivenessTier, { label: string; cls: string }> = {
          super: { label: t("effSuper"), cls: "bd-eff-super" },
          normal: { label: t("effEffective"), cls: "bd-eff-normal" },
          resist: { label: t("effResist"), cls: "bd-eff-resist" },
          immune: { label: t("effImmune"), cls: "bd-eff-immune" },
        };

        for (const m of activeSlotData.moves) {
          const meta = getMoveMeta(m.move);
          const eff =
            enemyActiveTypes.length > 0
              ? computeMoveEffectiveness(meta.type, meta.category, enemyActiveTypes, m.move)
              : null;
          const effBadge = eff ? effMetaByTier[eff.tier] : null;

          const btnWrap = document.createElement("div");
          btnWrap.className = "bd-move-wrap";

          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "bd-move-btn";
          btn.style.setProperty("--bd-move-col", meta.typeColor);
          btn.disabled = m.disabled;

          // Move type text intentionally omitted inside battle move button (visible via button color + hover tooltip!)
          btn.innerHTML = `
            <div class="bd-move-btn-top">
              <span class="bd-move-name">${meta.name}</span>
              ${renderMoveCategoryIconHtml(meta.category, meta.categoryLabel, "md")}
            </div>
            <div class="bd-move-btn-bottom">
              <div class="bd-move-bottom-left">
                ${effBadge ? `<span class="bd-move-eff ${effBadge.cls}">${effBadge.label}</span>` : ""}
              </div>
              <span class="bd-move-pp">PP ${m.pp}/${m.maxpp}</span>
            </div>
          `;

          btn.addEventListener("click", () => {
            playSfx("select");
            if (isDoubles && needsTargetChoiceInDoubles(m.target)) {
              const aliveFoes =
                (slotAlive.get("enemy:a") ? 1 : 0) + (slotAlive.get("enemy:b") ? 1 : 0);
              const canHitAlly =
                m.target === "normal" || m.target === "any" || m.target === "adjacentAllyOrSelf";
              const allyId: ActiveSlotId = decisionIdx === 0 ? "b" : "a";
              const allyAlive = Boolean(slotAlive.get(`player:${allyId}`));

              if (aliveFoes > 1 || (canHitAlly && allyAlive)) {
                pendingTargetMove = {
                  decisionIdx,
                  moveSlot: m.slot,
                  moveNameDisplay: meta.name,
                  moveTarget: m.target,
                  gimmick: armedGimmick,
                };
                renderStep();
                return;
              }
              const onlyFoeLoc = slotAlive.get("enemy:a") ? "+1" : "+2";
              const gimSuffix = armedGimmick ? ` ${armedGimmick}` : "";
              chosenActions[decisionIdx] = `move ${m.slot} ${onlyFoeLoc}${gimSuffix}`;
              if (armedGimmick) gimmickUsedByIdx = decisionIdx;
              submitIfDone(renderStep);
              return;
            }

            if (isDoubles && m.target === "adjacentAlly") {
              const allyLoc = decisionIdx === 0 ? "-2" : "-1";
              const gimSuffix = armedGimmick ? ` ${armedGimmick}` : "";
              chosenActions[decisionIdx] = `move ${m.slot} ${allyLoc}${gimSuffix}`;
              if (armedGimmick) gimmickUsedByIdx = decisionIdx;
              submitIfDone(renderStep);
              return;
            }

            const gimSuffix = armedGimmick ? ` ${armedGimmick}` : "";
            chosenActions[decisionIdx] = `move ${m.slot}${gimSuffix}`;
            if (armedGimmick) gimmickUsedByIdx = decisionIdx;
            submitIfDone(renderStep);
          });

          const tooltip = document.createElement("div");
          tooltip.className = "bd-move-tooltip";
          const powerStr = meta.basePower > 0 ? String(meta.basePower) : "—";
          const accStr = meta.accuracy === true ? "—" : `${meta.accuracy}%`;
          tooltip.innerHTML = `
            <div class="bd-tt-header">
              <span class="bd-tt-type" style="background:${meta.typeColor}">${meta.typeLabel}</span>
              <span class="bd-tt-cat-wrap">
                ${renderMoveCategoryIconHtml(meta.category, meta.categoryLabel, "sm")}
                <span>${meta.categoryLabel}</span>
              </span>
            </div>
            <div class="bd-tt-stats">
              <span>${t("powerLabel")} ${powerStr}</span>
              <span>${t("accuracyLabel")} ${accStr}</span>
            </div>
            ${
              eff && effBadge
                ? `<div class="bd-tt-eff ${effBadge.cls}">${effBadge.label} (${formatEffectivenessMultiplier(eff.multiplier)})</div>`
                : ""
            }
            ${meta.desc ? `<div class="bd-tt-desc">${meta.desc}</div>` : ""}
          `;

          btnWrap.appendChild(btn);
          btnWrap.appendChild(tooltip);
          movesGridEl.appendChild(btnWrap);
        }
      }

      // Party switch cards (prevent picking an already-chosen switch target for slot 2!)
      const alreadyPickedSlots = new Set(chosenSwitchTargets.values());
      const isTrapped = Boolean(activeSlotData?.trapped);

      for (const member of req.party) {
        const baseMemberEn = member.speciesName.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
        const monMeta =
          playerMonByEn.get(member.speciesName.toLowerCase()) ??
          playerMonByEn.get(baseMemberEn.toLowerCase()) ??
          monByEn.get(member.speciesName.toLowerCase()) ??
          monByEn.get(baseMemberEn.toLowerCase());
        const memberIsMega =
          /-Mega/i.test(member.speciesName) ||
          (Boolean(monMeta?.megaAssets) &&
            activeMegaBySide.player?.toLowerCase() === baseMemberEn.toLowerCase());
        const memberIsAlt =
          Boolean(monMeta?.altAssets) &&
          (/-Ash$/i.test(member.speciesName) ||
            /-Bond$/i.test(member.speciesName) ||
            monMeta?.altForme === "Greninja-Ash");
        const memberIconAtlasPng =
          memberIsMega && monMeta?.megaAssets?.frontAtlasPng
            ? monMeta.megaAssets.frontAtlasPng
            : memberIsAlt && monMeta?.altAssets?.frontAtlasPng
              ? monMeta.altAssets.frontAtlasPng
              : null;
        const wrap = document.createElement("div");
        wrap.className = "bd-switch-wrap";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `bd-switch-btn${member.active ? " bd-switch-active" : ""}${
          member.fainted ? " bd-switch-fainted" : ""
        }`;
        btn.disabled =
          member.active ||
          member.fainted ||
          alreadyPickedSlots.has(member.slot) ||
          (!isForceSwitch && isTrapped);

        if (monMeta) {
          btn.appendChild(
            createMiniPokemonIcon(monMeta.id, displayMonName(member.speciesName), {
              atlasPng: memberIconAtlasPng,
            })
          );
        }

        const info = document.createElement("div");
        info.className = "bd-switch-info";

        const head = document.createElement("div");
        head.className = "bd-switch-head";
        const nameSpan = document.createElement("span");
        nameSpan.className = "bd-switch-name";
        nameSpan.textContent = displayMonName(member.speciesName);
        head.appendChild(nameSpan);

        if (member.status && member.status !== "FNT") {
          const st = document.createElement("span");
          st.className = `bd-status-chip bd-status-${member.status.toLowerCase()}`;
          st.textContent = member.status;
          head.appendChild(st);
        }
        info.appendChild(head);

        const hpTrack = document.createElement("div");
        hpTrack.className = "bd-party-hp-track";
        const hpFill = document.createElement("div");
        hpFill.className = `bd-hp-fill ${hpColorClass(member.hpPercent)}`;
        hpFill.style.width = `${member.fainted ? 0 : member.hpPercent}%`;
        hpTrack.appendChild(hpFill);
        info.appendChild(hpTrack);

        btn.appendChild(info);

        btn.addEventListener("click", () => {
          playSfx("select");
          chosenActions[decisionIdx] = `switch ${member.slot}`;
          chosenSwitchTargets.set(decisionIdx, member.slot);
          submitIfDone(renderStep);
        });

        wrap.appendChild(btn);

        if (monMeta) {
          const tooltip = document.createElement("div");
          tooltip.className = "bd-party-tooltip";
          const dispTypes =
            memberIsMega && monMeta.megaTypes?.length ? monMeta.megaTypes : monMeta.types;
          const dispAbility =
            memberIsMega && monMeta.megaAbility ? monMeta.megaAbility : monMeta.ability;
          const typeBadges = dispTypes
            .map(
              (tp) =>
                `<span class="bd-tt-type" style="background:${TYPE_COLORS[tp] ?? "#555"}">${translateType(tp)}</span>`
            )
            .join(" ");
          const partyTera = monMeta.teraType ?? dispTypes[0];
          tooltip.innerHTML = `
            <div class="bd-tt-header">
              <span style="font-size:20px;color:#ffd166;">${displayMonName(member.speciesName)}</span>
              <span style="display:flex;gap:4px;">${typeBadges}</span>
            </div>
            <div class="bd-party-tt-row"><strong>${t("itemLabel")}:</strong> ${translateItem(monMeta.item)}</div>
            <div class="bd-party-tt-row"><strong>${t("abilityLabel")}:</strong> ${translateAbility(dispAbility)}</div>
            <div class="bd-party-tt-row"><strong>${t("natureLabel")}:</strong> ${translateNature(monMeta.nature)}</div>
            ${
              partyTera
                ? `<div class="bd-party-tt-row"><strong>${t("teraLabel")}:</strong> ${translateType(partyTera)}</div>`
                : ""
            }
          `;
          wrap.appendChild(tooltip);
        }

        switchRowEl.appendChild(wrap);
      }
    };

    renderStep();
  };

  let scene!: BlindDraftBattleScene;
  const bridge = new ShowdownClientBridge(
    {
      onStatus: (msg) => {
        statusEl.textContent = msg;
      },
      onLog: (text, kind) => {
        enqueueAnim(() => appendLog(text, kind));
      },
      onSwitch: (side, slot, speciesEn, hpPct, status) => {
        enqueueAnim(async () => {
          const key: FieldSlotKey = `${side}:${slot}`;
          const baseName = speciesEn.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
          activeSpeciesBySlot.set(key, baseName);
          slotAlive.set(key, true);

          const isMega =
            /-Mega/i.test(speciesEn) ||
            activeMegaBySide[side]?.toLowerCase() === baseName.toLowerCase();
          // Never prepend "Méga-" / "Mega " to the active Pokémon's name (the MEGA chip shows it cleanly)
          const dispName = displayMonName(baseName);

          const hud = hudMap.get(key);
          if (hud) {
            hud.root.classList.remove("bd-hud-hidden");
            hud.nameEl.textContent = dispName;
            updateHpBar(hud, hpPct);
          }

          if (side === "enemy") {
            upsertRevealedOpponent(speciesEn, { hpPercent: hpPct, status, fainted: false, isMega });
          }

          refreshSlotBadges(side, slot);
          await scene.animateSwitch(side, slot, speciesEn);
        });
      },
      onMegaEvo: (side, slot, baseSpeciesEn) => {
        enqueueAnim(async () => {
          activeMegaBySide[side] = baseSpeciesEn;
          const hud = hudMap.get(`${side}:${slot}`);
          if (hud) hud.nameEl.textContent = displayMonName(baseSpeciesEn);
          if (side === "enemy") {
            upsertRevealedOpponent(baseSpeciesEn, { isMega: true });
          }
          refreshSlotBadges(side, slot);
          await scene.animateMegaEvo(side, slot, baseSpeciesEn);
        });
      },
      onFormeChange: (side, slot, newSpeciesEn) => {
        enqueueAnim(async () => {
          const baseName = newSpeciesEn.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
          activeSpeciesBySlot.set(`${side}:${slot}`, baseName);
          const hud = hudMap.get(`${side}:${slot}`);
          if (hud) hud.nameEl.textContent = displayMonName(baseName);
          if (side === "enemy") {
            upsertRevealedOpponent(newSpeciesEn, { isAlt: /-Ash$/i.test(newSpeciesEn) });
          }
          refreshSlotBadges(side, slot);
          await scene.animateFormeChange(side, slot, newSpeciesEn);
        });
      },
      onTerastallize: (side, slot, teraType) => {
        enqueueAnim(async () => {
          const sp = activeSpeciesBySlot.get(`${side}:${slot}`) || "";
          activeTeraBySide[side] = { species: sp, type: teraType };
          refreshSlotBadges(side, slot);
          await scene.animateTerastallize(side, slot, teraType);
        });
      },
      onMove: (side, slot, moveNameEn, targetSide, targetSlot) => {
        enqueueAnim(async () => {
          await scene.animateMove(
            side,
            slot,
            moveNameEn,
            translateMove(moveNameEn),
            targetSide,
            targetSlot
          );
        });
      },
      onDamage: (side, slot, speciesEn, hpPct, status, fainted, effectiveness) => {
        enqueueAnim(async () => {
          const hud = hudMap.get(`${side}:${slot}`);
          if (hud) updateHpBar(hud, hpPct);
          if (side === "enemy") {
            upsertRevealedOpponent(speciesEn, { hpPercent: hpPct, status, fainted });
          }
          await scene.animateHit(side, slot, effectiveness);
        });
      },
      onHeal: (side, slot, speciesEn, hpPct, status) => {
        enqueueAnim(async () => {
          const hud = hudMap.get(`${side}:${slot}`);
          if (hud) updateHpBar(hud, hpPct);
          if (side === "enemy") {
            upsertRevealedOpponent(speciesEn, { hpPercent: hpPct, status, fainted: false });
          }
          await scene.animateHeal(side, slot);
        });
      },
      onStatChange: (_side, _slot, delta) => {
        enqueueAnim(() => {
          playSfx(delta > 0 ? "stat_up" : "stat_down");
        });
      },
      onEffectsUpdate: (side, slot, effects) => {
        enqueueAnim(() => {
          lastEffectsBySlot.set(`${side}:${slot}`, effects);
          refreshSlotBadges(side, slot);
        });
      },
      onEffectiveness: (side, slot, kind) => {
        enqueueAnim(() => {
          if (kind === "immune" || kind === "miss") playSfx("error");
          const map: Record<typeof kind, { text: string; color: string }> = {
            super: { text: t("superEffective"), color: "#64dfdf" },
            resist: { text: t("notVeryEffective"), color: "#b6b4c8" },
            immune: { text: t("noEffect"), color: "#cbd5e1" },
            crit: { text: t("critHit"), color: "#ffd166" },
            miss: { text: t("missed"), color: "#ff9aa2" },
          };
          scene.showFloatingCallout(side, slot, map[kind].text, map[kind].color);
        });
      },
      onFaint: (side, slot, speciesEn) => {
        enqueueAnim(async () => {
          const key: FieldSlotKey = `${side}:${slot}`;
          slotAlive.set(key, false);
          const hud = hudMap.get(key);
          if (hud) updateHpBar(hud, 0);
          if (side === "enemy") {
            enemyFaintedCount = Math.min(enemyTeamTotal, enemyFaintedCount + 1);
            upsertRevealedOpponent(speciesEn, { hpPercent: 0, fainted: true });
          } else {
            playerFaintedCount = Math.min(reveal.playerTeam.length, playerFaintedCount + 1);
          }
          await scene.animateFaint(side, slot);
          if (isDoubles && hud) {
            hud.root.classList.add("bd-hud-hidden");
          }
        });
      },
      onRequest: (req) => {
        enqueueAnim(() => {
          renderRequestControls(req);
        });
      },
      onInvalidChoice: () => {
        // Recover immediately so battle controls never stay locked if Showdown rejects an action
        enqueueAnim(() => {
          if (lastRequest) {
            renderRequestControls(lastRequest);
          }
        });
      },
      onTimerUpdate: (text, active) => {
        if (timerPillEl) {
          if (active) {
            timerPillEl.style.display = "inline-flex";
            const match = text.match(/(\d+)\s*sec/i);
            timerPillEl.textContent = match
              ? `${t("timerActiveLabel")}: ${match[1]}s`
              : `${t("timerActiveLabel")}: ON`;
            if (timerBtnEl) timerBtnEl.style.display = "none";
          } else {
            timerPillEl.style.display = "none";
          }
        }
      },
      onBattleEnd: (won) => {
        enqueueAnim(async () => {
          forfeitBtn.disabled = true;
          setControlsDisabled(true);

          if (isPvp) {
            onPvpGameEnd?.(won);
          } else {
            recordBattleResult(reveal.date, won, todayParis);
          }

          const playerAliveCount = Math.max(0, reveal.playerTeam.length - playerFaintedCount);
          const enemyAliveCount = Math.max(0, enemyTeamTotal - enemyFaintedCount);
          const actionLabel =
            isPvp && reveal.bo3 && (reveal.gameNumber ?? 1) === 1
              ? t("nextBo3GameBtn")
              : t("returnToLobbyBtn");

          await playBattleOutcomeSplash({
            stageWrap,
            won,
            isPvp,
            enemyTrainer: reveal.enemyTrainer,
            playerTeamCount: reveal.playerTeam.length,
            playerAliveCount,
            enemyTeamCount: enemyTeamTotal,
            enemyAliveCount,
            actionLabel,
            onAction: () => {
              cleanup();
              onReturnHome();
            },
            isCancelled: () => cleaned,
          });
        });
      },
      onError: (errMsg) => {
        statusEl.textContent = errMsg;
        appendLog(errMsg, "ko");
      },
    },
    speciesMap,
    () => getTrainerDisplayName(reveal.enemyTrainer)
  );

  const unsubscribeLang = onLangChange(() => {
    const localizedTrainer = getTrainerDisplayName(reveal.enemyTrainer);
    trainerNameHeaderEl.textContent = localizedTrainer;
    for (const [k, hud] of hudMap.entries()) {
      if (!hud.metaEl) continue;
      if (k.startsWith("enemy:")) hud.metaEl.textContent = localizedTrainer;
      else hud.metaEl.textContent = getPlayerDisplayName();
    }
    forfeitBtn.textContent = t("forfeit");
    if (timerBtnEl) timerBtnEl.textContent = t("activateTimerBtn");
    renderOpponentRoster();
    if (lastRequest) renderRequestControls(lastRequest);
  });

  if (timerBtnEl) {
    timerBtnEl.addEventListener("click", () => {
      playSfx("select");
      bridge.requestTimerOn();
      if (timerBtnEl) timerBtnEl.disabled = true;
    });
  }

  forfeitBtn.addEventListener("click", () => {
    playSfx("error");
    bridge.forfeit();
  });

  scene = new BlindDraftBattleScene(reveal, () => {
    if (!isPvp) {
      beginBattleAttempt(reveal.date);
    }
    enqueueAnim(() =>
      playVsIntro({
        stageWrap,
        enemyTrainer: reveal.enemyTrainer,
        playerTeamCount: reveal.playerTeam.length,
        enemyTeamCount: reveal.enemyTeam.length,
        isCancelled: () => cleaned,
      })
    );
    bridge.connectAndStart(reveal.showdown);
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: phaserMount,
    width: 320 * FIELD_SCALE,
    height: 132 * FIELD_SCALE,
    backgroundColor: "#14111c",
    pixelArt: true,
    antialias: false,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  });

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    unsubscribeLang();
    stopBgm();
    scene.markDestroyed();
    bridge.disconnect();
    try {
      game.destroy(true);
    } catch {
      // ignore
    }
  };

  return cleanup;
}
