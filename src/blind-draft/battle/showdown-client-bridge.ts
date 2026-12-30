/**
 * WebSocket client bridge between the Blind Starter frontend (Phaser battle scene)
 * and the local Pokémon Showdown server (Singles 1v1 vs Bot & Doubles 2v2 PvP).
 */

import { SHOWDOWN_WS_URL } from "../api-client";
import { getLang, t, translateMove, translateStat, translateType } from "../i18n";

export type RelativeSide = "player" | "enemy";
export type ActiveSlotId = "a" | "b";
export type FieldSlotKey = `${RelativeSide}:${ActiveSlotId}`;

export interface BattleMoveOption {
  slot: number;
  move: string;
  id: string;
  pp: number;
  maxpp: number;
  disabled: boolean;
  target: string;
}

export interface BattleActiveSlot {
  slotIndex: number; // 0 for 'a', 1 for 'b'
  moves: BattleMoveOption[];
  canMegaEvo: boolean;
  canTerastallize: string | null;
  trapped: boolean;
}

export interface BattlePartyMember {
  slot: number;
  ident: string;
  speciesName: string;
  active: boolean;
  hp: number;
  maxHp: number;
  hpPercent: number;
  status: string;
  fainted: boolean;
  commanding: boolean;
}

export interface BattleRequestState {
  rqid: number;
  wait: boolean;
  forceSwitch: boolean[];
  activeSlots: BattleActiveSlot[];
  party: BattlePartyMember[];
}

export interface ActiveEffectsSnapshot {
  status: string;
  boosts: Record<string, number>;
  volatiles: string[];
}

export type HitEffectiveness = "normal" | "super" | "resist" | "passive";

export interface ShowdownBridgeCallbacks {
  onStatus?: (message: string) => void;
  onLog?: (text: string, kind?: "normal" | "turn" | "ko" | "win") => void;
  onSwitch?: (
    side: RelativeSide,
    slot: ActiveSlotId,
    speciesEn: string,
    hpPercent: number,
    status: string
  ) => void;
  onMove?: (
    side: RelativeSide,
    slot: ActiveSlotId,
    moveNameEn: string,
    targetSide: RelativeSide,
    targetSlot: ActiveSlotId
  ) => void;
  onDamage?: (
    side: RelativeSide,
    slot: ActiveSlotId,
    speciesEn: string,
    hpPercent: number,
    status: string,
    fainted: boolean,
    effectiveness: HitEffectiveness
  ) => void;
  onHeal?: (
    side: RelativeSide,
    slot: ActiveSlotId,
    speciesEn: string,
    hpPercent: number,
    status: string
  ) => void;
  onEffectiveness?: (
    side: RelativeSide,
    slot: ActiveSlotId,
    kind: "super" | "resist" | "immune" | "crit" | "miss"
  ) => void;
  onStatChange?: (side: RelativeSide, slot: ActiveSlotId, delta: number) => void;
  onEffectsUpdate?: (side: RelativeSide, slot: ActiveSlotId, effects: ActiveEffectsSnapshot) => void;
  onMegaEvo?: (side: RelativeSide, slot: ActiveSlotId, baseSpeciesEn: string) => void;
  onFormeChange?: (side: RelativeSide, slot: ActiveSlotId, newSpeciesEn: string) => void;
  onTerastallize?: (side: RelativeSide, slot: ActiveSlotId, teraType: string) => void;
  onFaint?: (side: RelativeSide, slot: ActiveSlotId, speciesEn: string) => void;
  onRequest?: (request: BattleRequestState) => void;
  onInvalidChoice?: (message: string) => void;
  onTimerUpdate?: (text: string, active: boolean) => void;
  onBattleEnd?: (won: boolean, winnerName: string) => void;
  onError?: (message: string) => void;
}

export interface ConnectBattleParams {
  format: string;
  playerTeamPacked: string;
  enemyTeamPacked: string;
  enemyName: string;
  pvpToken?: string | undefined;
  pvpSide?: "p1" | "p2" | undefined;
  playerName?: string | undefined;
  timerSeconds?: number | undefined;
}

function parseCondition(condition: string): {
  hp: number;
  maxHp: number;
  hpPercent: number;
  status: string;
  fainted: boolean;
} {
  const trimmed = (condition || "").trim();
  if (trimmed === "0 fnt" || trimmed.endsWith(" fnt")) {
    return { hp: 0, maxHp: 100, hpPercent: 0, status: "FNT", fainted: true };
  }
  const [hpPart, statusPart] = trimmed.split(" ");
  const [curStr, maxStr] = (hpPart || "100/100").split("/");
  const hp = Number.parseInt(curStr, 10);
  const maxHp = Number.parseInt(maxStr || "100", 10);
  const validHp = Number.isNaN(hp) ? 100 : hp;
  const validMax = Number.isNaN(maxHp) || maxHp <= 0 ? 100 : maxHp;
  const hpPercent = Math.max(0, Math.min(100, Math.round((validHp / validMax) * 100)));
  return {
    hp: validHp,
    maxHp: validMax,
    hpPercent,
    status: (statusPart || "").toUpperCase(),
    fainted: validHp <= 0,
  };
}

function parseSpeciesFromDetails(details: string): string {
  return (details || "").split(",")[0].trim();
}

export class ShowdownClientBridge {
  private ws: WebSocket | null = null;
  private roomId: string | null = null;
  private playerUsername = "";
  private opponentUsername = "";
  private myRawSide: "p1" | "p2" = "p1";
  private lastRqid = 0;
  private battleStarted = false;
  private battleEnded = false;
  private callbacks: ShowdownBridgeCallbacks;
  private speciesNameMap: Map<string, { fr: string; en: string }>;
  private getEnemyDisplayName?: (() => string) | undefined;

  private slotEffects = new Map<
    FieldSlotKey,
    { status: string; boosts: Record<string, number>; volatiles: Set<string> }
  >();
  private slotSpecies = new Map<FieldSlotKey, string>();
  private pendingHitEff = new Map<FieldSlotKey, "normal" | "super" | "resist">();

  constructor(
    callbacks: ShowdownBridgeCallbacks,
    speciesNameMap: Map<string, { fr: string; en: string }> = new Map(),
    getEnemyDisplayName?: () => string
  ) {
    this.callbacks = callbacks;
    this.speciesNameMap = speciesNameMap;
    this.getEnemyDisplayName = getEnemyDisplayName;
    this.resetSlots();
  }

  private resetSlots(): void {
    const keys: FieldSlotKey[] = ["player:a", "player:b", "enemy:a", "enemy:b"];
    for (const k of keys) {
      this.slotEffects.set(k, { status: "", boosts: {}, volatiles: new Set() });
      this.pendingHitEff.set(k, "normal");
    }
    this.slotSpecies.clear();
  }

  private parseIdent(ident: string): { side: RelativeSide; slot: ActiveSlotId; key: FieldSlotKey } | null {
    const raw = (ident || "").trim();
    const rawSide: "p1" | "p2" | null = raw.startsWith("p1")
      ? "p1"
      : raw.startsWith("p2")
        ? "p2"
        : null;
    if (!rawSide) return null;
    const third = raw[2];
    const slot: ActiveSlotId = third === "b" ? "b" : "a";
    const side: RelativeSide = rawSide === this.myRawSide ? "player" : "enemy";
    return { side, slot, key: `${side}:${slot}` };
  }

  private emitEffects(side: RelativeSide, slot: ActiveSlotId): void {
    const key: FieldSlotKey = `${side}:${slot}`;
    const st = this.slotEffects.get(key) ?? { status: "", boosts: {}, volatiles: new Set() };
    const cleanBoosts: Record<string, number> = {};
    for (const [k, v] of Object.entries(st.boosts)) {
      if (v !== 0) cleanBoosts[k] = v;
    }
    this.callbacks.onEffectsUpdate?.(side, slot, {
      status: st.status,
      boosts: cleanBoosts,
      volatiles: Array.from(st.volatiles),
    });
  }

  private displaySpecies(speciesEn: string): string {
    const base = speciesEn.replace(/-(Mega(-[XYZ])?|Bond|Ash)$/i, "");
    const entry =
      this.speciesNameMap.get(speciesEn.toLowerCase()) ??
      this.speciesNameMap.get(base.toLowerCase());
    if (!entry) return speciesEn;
    return getLang() === "fr" ? entry.fr : entry.en;
  }

  connectAndStart(params: ConnectBattleParams): void {
    this.disconnect();
    this.battleStarted = false;
    this.battleEnded = false;
    this.roomId = null;
    this.myRawSide = params.pvpSide ?? "p1";
    this.resetSlots();

    const cleanPrefix = (params.playerName || "Player").replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "Player";
    const suffix = Math.floor(1000 + Math.random() * 9000);
    this.playerUsername = `${cleanPrefix}${suffix}`;

    this.callbacks.onStatus?.(
      params.pvpToken ? t("waitingPvpStart") : t("connectingShowdown")
    );
    const ws = new WebSocket(SHOWDOWN_WS_URL);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.callbacks.onStatus?.(
        params.pvpToken ? t("waitingPvpStart") : t("connectingShowdown")
      );
    });

    ws.addEventListener("message", (event) => {
      const raw = typeof event.data === "string" ? event.data : "";
      this.handleRawMessage(raw, params);
    });

    ws.addEventListener("error", () => {
      if (!this.battleEnded) {
        this.callbacks.onError?.(`WebSocket error (${SHOWDOWN_WS_URL})`);
      }
    });
  }

  private sendRaw(command: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(command);
    }
  }

  chooseMove(moveSlot: number, gimmick?: "mega" | "terastallize"): void {
    if (!this.roomId || this.battleEnded) return;
    const suffix = gimmick ? ` ${gimmick}` : "";
    this.sendRaw(`${this.roomId}|/choose move ${moveSlot}${suffix}|${this.lastRqid}`);
  }

  chooseSwitch(partySlot: number): void {
    if (!this.roomId || this.battleEnded) return;
    this.sendRaw(`${this.roomId}|/choose switch ${partySlot}|${this.lastRqid}`);
  }

  chooseCombined(choices: string[]): void {
    if (!this.roomId || this.battleEnded || choices.length === 0) return;
    this.sendRaw(`${this.roomId}|/choose ${choices.join(", ")}|${this.lastRqid}`);
  }

  requestTimerOn(): void {
    if (!this.roomId || this.battleEnded) return;
    this.sendRaw(`${this.roomId}|/timer on`);
  }

  forfeit(): void {
    if (!this.roomId || this.battleEnded) return;
    this.sendRaw(`${this.roomId}|/forfeit`);
  }

  disconnect(): void {
    if (this.ws) {
      try {
        if (this.roomId && !this.battleEnded) {
          this.sendRaw(`${this.roomId}|/forfeit`);
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private handleRawMessage(raw: string, params: ConnectBattleParams): void {
    const lines = raw.split("\n");
    let currentRoom = "";

    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith(">")) {
        currentRoom = line.slice(1).trim();
        continue;
      }
      if (!line.startsWith("|")) continue;

      const parts = line.split("|");
      const cmd = parts[1];

      if (!currentRoom) {
        if (cmd === "challstr" && !this.battleStarted) {
          this.battleStarted = true;
          this.sendRaw(`|/trn ${this.playerUsername},0,`);
          setTimeout(() => {
            if (params.pvpToken) {
              const pvpPayload = JSON.stringify({
                token: params.pvpToken,
                side: params.pvpSide ?? "p1",
                format: params.format,
                team: params.playerTeamPacked,
                playerName: params.playerName || this.playerUsername,
                timerSeconds: params.timerSeconds ?? 0,
              });
              this.sendRaw(`|/blindpvp ${pvpPayload}`);
            } else {
              const payload = JSON.stringify({
                format: params.format,
                playerTeam: params.playerTeamPacked,
                enemyTeam: params.enemyTeamPacked,
                enemyName: params.enemyName,
              });
              this.sendRaw(`|/blindbattle ${payload}`);
            }
          }, 120);
        } else if (cmd === "blindpvpwait") {
          this.callbacks.onStatus?.(t("waitingPvpStart"));
        } else if (cmd === "blindbattle") {
          this.roomId = parts[2];
          this.opponentUsername = parts[3] || params.enemyName;
          if (parts[4] === "p1" || parts[4] === "p2") {
            this.myRawSide = parts[4];
          }
          this.callbacks.onStatus?.(t("battleStarted"));
        } else if (cmd === "popup" || cmd === "error") {
          const msg = parts.slice(2).join("|");
          if (msg) this.callbacks.onError?.(msg);
        }
        continue;
      }

      if (this.roomId && currentRoom !== this.roomId) continue;
      if (!this.roomId && currentRoom.startsWith("battle-")) {
        this.roomId = currentRoom;
      }

      switch (cmd) {
        case "turn": {
          this.callbacks.onLog?.(t("turnBanner", { n: parts[2] }), "turn");
          break;
        }
        case "switch":
        case "drag": {
          const parsed = this.parseIdent(parts[2] || "");
          const speciesEn = parseSpeciesFromDetails(parts[3] || "");
          const cond = parseCondition(parts[4] || "100/100");
          if (parsed && speciesEn) {
            this.slotSpecies.set(parsed.key, speciesEn);
            this.slotEffects.set(parsed.key, {
              status: cond.fainted ? "" : cond.status,
              boosts: {},
              volatiles: new Set(),
            });
            this.callbacks.onSwitch?.(parsed.side, parsed.slot, speciesEn, cond.hpPercent, cond.status);
            this.emitEffects(parsed.side, parsed.slot);
            this.callbacks.onLog?.(
              parsed.side === "player"
                ? t("sendsOutPlayer", { name: this.displaySpecies(speciesEn) })
                : t("sendsOutEnemy", {
                    trainer: this.getEnemyDisplayName?.() || params.enemyName,
                    name: this.displaySpecies(speciesEn),
                  })
            );
          }
          break;
        }
        case "move": {
          const actor = this.parseIdent(parts[2] || "");
          const moveNameEn = parts[3] || "";
          const target = this.parseIdent(parts[4] || "");
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          for (const k of this.pendingHitEff.keys()) {
            this.pendingHitEff.set(k, "normal");
          }
          if (actor) {
            const targetSide: RelativeSide =
              target?.side ?? (actor.side === "player" ? "enemy" : "player");
            const targetSlot: ActiveSlotId = target?.slot ?? "a";
            this.callbacks.onMove?.(actor.side, actor.slot, moveNameEn, targetSide, targetSlot);
            this.callbacks.onLog?.(
              t("usedMove", {
                name: this.displaySpecies(this.slotSpecies.get(actor.key) || actorRaw),
                move: translateMove(moveNameEn),
              })
            );
          }
          break;
        }
        case "-damage": {
          const parsed = this.parseIdent(parts[2] || "");
          const cond = parseCondition(parts[3] || "");
          const fromTag = parts.slice(4).some((p) => p.startsWith("[from]"));
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed) {
            const sp = this.slotSpecies.get(parsed.key) || actorRaw;
            const st = this.slotEffects.get(parsed.key);
            if (st && !cond.fainted && cond.status) {
              st.status = cond.status;
              this.emitEffects(parsed.side, parsed.slot);
            }
            const eff: HitEffectiveness = fromTag
              ? "passive"
              : this.pendingHitEff.get(parsed.key) ?? "normal";
            this.pendingHitEff.set(parsed.key, "normal");
            this.callbacks.onDamage?.(
              parsed.side,
              parsed.slot,
              sp,
              cond.hpPercent,
              cond.status,
              cond.fainted,
              eff
            );
          }
          break;
        }
        case "-heal": {
          const parsed = this.parseIdent(parts[2] || "");
          const cond = parseCondition(parts[3] || "");
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed) {
            const sp = this.slotSpecies.get(parsed.key) || actorRaw;
            this.callbacks.onHeal?.(parsed.side, parsed.slot, sp, cond.hpPercent, cond.status);
            this.callbacks.onLog?.(t("healed", { name: this.displaySpecies(sp) }));
          }
          break;
        }
        case "-status": {
          const parsed = this.parseIdent(parts[2] || "");
          const status = (parts[3] || "").toUpperCase();
          if (parsed && status) {
            const st = this.slotEffects.get(parsed.key);
            if (st) st.status = status;
            this.emitEffects(parsed.side, parsed.slot);
            this.callbacks.onLog?.(t("statusInflicted", { status }));
          }
          break;
        }
        case "-curestatus": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) {
            const st = this.slotEffects.get(parsed.key);
            if (st) st.status = "";
            this.emitEffects(parsed.side, parsed.slot);
          }
          break;
        }
        case "-boost": {
          const parsed = this.parseIdent(parts[2] || "");
          const stat = (parts[3] || "").toLowerCase();
          const amount = Number.parseInt(parts[4] || "1", 10) || 1;
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed && stat) {
            const st = this.slotEffects.get(parsed.key);
            if (st) {
              const cur = st.boosts[stat] ?? 0;
              st.boosts[stat] = Math.max(-6, Math.min(6, cur + amount));
            }
            this.emitEffects(parsed.side, parsed.slot);
            this.callbacks.onStatChange?.(parsed.side, parsed.slot, amount);
            this.callbacks.onLog?.(
              t("statBoosted", {
                name: this.displaySpecies(this.slotSpecies.get(parsed.key) || actorRaw),
                stat: translateStat(stat),
                n: amount,
              })
            );
          }
          break;
        }
        case "-unboost": {
          const parsed = this.parseIdent(parts[2] || "");
          const stat = (parts[3] || "").toLowerCase();
          const amount = Number.parseInt(parts[4] || "1", 10) || 1;
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed && stat) {
            const st = this.slotEffects.get(parsed.key);
            if (st) {
              const cur = st.boosts[stat] ?? 0;
              st.boosts[stat] = Math.max(-6, Math.min(6, cur - amount));
            }
            this.emitEffects(parsed.side, parsed.slot);
            this.callbacks.onStatChange?.(parsed.side, parsed.slot, -amount);
            this.callbacks.onLog?.(
              t("statLowered", {
                name: this.displaySpecies(this.slotSpecies.get(parsed.key) || actorRaw),
                stat: translateStat(stat),
                n: amount,
              })
            );
          }
          break;
        }
        case "-setboost": {
          const parsed = this.parseIdent(parts[2] || "");
          const stat = (parts[3] || "").toLowerCase();
          const amount = Number.parseInt(parts[4] || "0", 10) || 0;
          if (parsed && stat) {
            const st = this.slotEffects.get(parsed.key);
            if (st) st.boosts[stat] = Math.max(-6, Math.min(6, amount));
            this.emitEffects(parsed.side, parsed.slot);
          }
          break;
        }
        case "-clearboost": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) {
            const st = this.slotEffects.get(parsed.key);
            if (st) st.boosts = {};
            this.emitEffects(parsed.side, parsed.slot);
          }
          break;
        }
        case "-clearallboost": {
          for (const [key, st] of this.slotEffects.entries()) {
            st.boosts = {};
            const [s, sl] = key.split(":") as [RelativeSide, ActiveSlotId];
            this.emitEffects(s, sl);
          }
          break;
        }
        case "-clearnegativeboost": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) {
            const st = this.slotEffects.get(parsed.key);
            if (st) {
              for (const k of Object.keys(st.boosts)) {
                if (st.boosts[k] < 0) delete st.boosts[k];
              }
            }
            this.emitEffects(parsed.side, parsed.slot);
          }
          break;
        }
        case "-start": {
          const parsed = this.parseIdent(parts[2] || "");
          const eff = (parts[3] || "").trim();
          if (parsed && eff && !eff.startsWith("typechange")) {
            this.slotEffects.get(parsed.key)?.volatiles.add(eff);
            this.emitEffects(parsed.side, parsed.slot);
          }
          break;
        }
        case "-end": {
          const parsed = this.parseIdent(parts[2] || "");
          const eff = (parts[3] || "").trim();
          if (parsed && eff) {
            this.slotEffects.get(parsed.key)?.volatiles.delete(eff);
            this.emitEffects(parsed.side, parsed.slot);
          }
          break;
        }
        case "-mega": {
          const parsed = this.parseIdent(parts[2] || "");
          const baseSpecies = (parts[3] || "").trim() || (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed && baseSpecies) {
            this.callbacks.onMegaEvo?.(parsed.side, parsed.slot, baseSpecies);
            this.callbacks.onLog?.(
              t("megaEvolvedLog", { name: this.displaySpecies(baseSpecies) }),
              "turn"
            );
          }
          break;
        }
        case "-formechange":
        case "detailschange": {
          const parsed = this.parseIdent(parts[2] || "");
          const newSpeciesEn = parseSpeciesFromDetails(parts[3] || "");
          if (parsed && newSpeciesEn && !/-Mega/i.test(newSpeciesEn)) {
            this.slotSpecies.set(parsed.key, newSpeciesEn);
            this.callbacks.onFormeChange?.(parsed.side, parsed.slot, newSpeciesEn);
            const formeLabel =
              /-Ash$/i.test(newSpeciesEn)
                ? getLang() === "fr"
                  ? "Amphinobi-Sacha"
                  : "Ash-Greninja"
                : newSpeciesEn;
            this.callbacks.onLog?.(
              t("formeChangedLog", {
                name: this.displaySpecies(newSpeciesEn),
                forme: formeLabel,
              }),
              "turn"
            );
          }
          break;
        }
        case "-terastallize": {
          const parsed = this.parseIdent(parts[2] || "");
          const teraType = (parts[3] || "").trim();
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed && teraType) {
            const sp = this.slotSpecies.get(parsed.key) || actorRaw;
            this.callbacks.onTerastallize?.(parsed.side, parsed.slot, teraType);
            this.callbacks.onLog?.(
              t("terastallizedLog", {
                name: this.displaySpecies(sp),
                type: translateType(teraType),
              }),
              "turn"
            );
          }
          break;
        }
        case "-supereffective": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) {
            this.pendingHitEff.set(parsed.key, "super");
            this.callbacks.onEffectiveness?.(parsed.side, parsed.slot, "super");
          }
          this.callbacks.onLog?.(t("superEffective"));
          break;
        }
        case "-resisted": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) {
            this.pendingHitEff.set(parsed.key, "resist");
            this.callbacks.onEffectiveness?.(parsed.side, parsed.slot, "resist");
          }
          this.callbacks.onLog?.(t("notVeryEffective"));
          break;
        }
        case "-immune": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) this.callbacks.onEffectiveness?.(parsed.side, parsed.slot, "immune");
          this.callbacks.onLog?.(t("noEffect"));
          break;
        }
        case "-crit": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) this.callbacks.onEffectiveness?.(parsed.side, parsed.slot, "crit");
          this.callbacks.onLog?.(t("critHit"));
          break;
        }
        case "-miss": {
          const parsed = this.parseIdent(parts[2] || "");
          if (parsed) this.callbacks.onEffectiveness?.(parsed.side, parsed.slot, "miss");
          this.callbacks.onLog?.(t("missed"));
          break;
        }
        case "faint": {
          const parsed = this.parseIdent(parts[2] || "");
          const actorRaw = (parts[2] || "").split(":")[1]?.trim() || "";
          if (parsed) {
            const sp = this.slotSpecies.get(parsed.key) || actorRaw;
            this.slotEffects.set(parsed.key, { status: "", boosts: {}, volatiles: new Set() });
            this.emitEffects(parsed.side, parsed.slot);
            this.callbacks.onFaint?.(parsed.side, parsed.slot, sp);
            this.callbacks.onLog?.(t("fainted", { name: this.displaySpecies(sp) }), "ko");
          }
          break;
        }
        case "request": {
          const rawJson = parts.slice(2).join("|").trim();
          if (!rawJson || rawJson === "null") break;
          try {
            const req = JSON.parse(rawJson);
            this.lastRqid = Number(req.rqid || 0);
            if (req.side?.id === "p1" || req.side?.id === "p2") {
              this.myRawSide = req.side.id;
            }

            const activeSlots: BattleActiveSlot[] = Array.isArray(req.active)
              ? req.active.map((act: any, slotIndex: number) => ({
                  slotIndex,
                  trapped: Boolean(act?.trapped),
                  canMegaEvo: Boolean(act?.canMegaEvo),
                  canTerastallize: act?.canTerastallize ? String(act.canTerastallize) : null,
                  moves: Array.isArray(act?.moves)
                    ? act.moves.map((m: any, idx: number) => ({
                        slot: idx + 1,
                        move: String(m.move || m.id || `Move ${idx + 1}`),
                        id: String(m.id || ""),
                        pp: Number(m.pp ?? 10),
                        maxpp: Number(m.maxpp ?? 10),
                        disabled: Boolean(m.disabled),
                        // IMPORTANT: Showdown omits `target` for locked moves (e.g. Outrage turn 2/3, Recharge, Struggle).
                        // Never default missing target to "normal" or Doubles will send an invalid target (+1)!
                        target: m.target ? String(m.target) : "",
                      }))
                    : [],
                }))
              : [];

            const forceSwitch: boolean[] = Array.isArray(req.forceSwitch)
              ? req.forceSwitch.map((b: unknown) => Boolean(b))
              : [];

            const party: BattlePartyMember[] = Array.isArray(req.side?.pokemon)
              ? req.side.pokemon.map((p: any, idx: number) => {
                  const cond = parseCondition(String(p.condition || "100/100"));
                  return {
                    slot: idx + 1,
                    ident: String(p.ident || ""),
                    speciesName: parseSpeciesFromDetails(String(p.details || "")),
                    active: Boolean(p.active),
                    hp: cond.hp,
                    maxHp: cond.maxHp,
                    hpPercent: cond.hpPercent,
                    status: cond.status,
                    fainted: cond.fainted,
                    commanding: Boolean(p.commanding),
                  };
                })
              : [];

            this.callbacks.onRequest?.({
              rqid: this.lastRqid,
              wait: Boolean(req.wait),
              forceSwitch,
              activeSlots,
              party,
            });
          } catch {
            // ignore malformed request
          }
          break;
        }
        case "inactive": {
          const msg = parts.slice(2).join("|").trim();
          if (msg) this.callbacks.onTimerUpdate?.(msg, true);
          break;
        }
        case "inactiveoff": {
          const msg = parts.slice(2).join("|").trim();
          this.callbacks.onTimerUpdate?.(msg, false);
          break;
        }
        case "win": {
          if (this.battleEnded) break;
          this.battleEnded = true;
          const winner = (parts[2] || "").trim();
          const won =
            winner.toLowerCase() === this.playerUsername.toLowerCase() ||
            (this.opponentUsername !== "" &&
              winner.toLowerCase() !== this.opponentUsername.toLowerCase());
          this.callbacks.onLog?.(won ? t("winLog") : t("loseLog"), "win");
          this.callbacks.onBattleEnd?.(won, winner);
          break;
        }
        case "tie": {
          if (this.battleEnded) break;
          this.battleEnded = true;
          this.callbacks.onBattleEnd?.(false, "Tie");
          break;
        }
        case "error": {
          const msg = parts.slice(2).join("|");
          if (msg) {
            this.callbacks.onLog?.(msg);
            if (msg.includes("[Invalid choice]")) {
              this.callbacks.onInvalidChoice?.(msg);
            }
          }
          break;
        }
      }
    }
  }
}
