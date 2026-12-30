import type {
  ChallengeMode,
  DraftRevealResponse,
  DuelAcquisitionMode,
  DuelBattleFormat,
  DuelDraftModeSetting,
  DuelLobbyRoom,
  DuelRoomState,
  RevealedPokemon,
  SelectableKit,
  UserProfile,
} from "../types";
import { apiAssetUrl } from "../api-client";
import { duckBgm, getBattleBgmPool, playCryAudio, playSfx } from "../audio-manager";
import {
  getAbilityDesc,
  getItemDesc,
  getLang,
  getMoveMeta,
  t,
  translateAbility,
  translateItem,
  translateStat,
  translateType,
  TYPE_COLORS,
} from "../i18n";
import {
  getLatestDuelRoom,
  getLatestLobbyRooms,
  onDuelEvent,
  sendRealtime,
  type RealtimeDuelEvent,
} from "../realtime-client";
import {
  createAbilitiesClueEl,
  createEggClueEl,
  createMovesetClueEl,
  createMysterySubstituteEl,
} from "./clue-renderer";
import { createPokeballIcon } from "./pokeball-icon";
import { createAtlasPreviewCanvas } from "./sprite-preview";
import { renderMoveCategoryIconHtml } from "./type-badges";

function createPixelSpeakerSvg(): string {
  return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="image-rendering:pixelated;vertical-align:middle;">
    <path d="M2 6h3l4-3v10l-4-3H2V6z" fill="currentColor"/>
    <path d="M11 5h1v6h-1V5zm2-2h1v10h-1V3z" fill="currentColor"/>
  </svg>`;
}

function createMysterySubstitute(): HTMLElement {
  return createMysterySubstituteEl("compact");
}

function modeLabel(mode: ChallengeMode | "RANDOM"): string {
  if (mode === "RANDOM") return t("ruleDraftRandom");
  if (mode === "EGG_COLORS") return t("duelModeEgg");
  if (mode === "POKEDEX_DESC") return t("duelModeDesc");
  if (mode === "MOVESET") return t("duelModeMoveset");
  if (mode === "ABILITY") return t("duelModeAbility");
  return t("duelModeCry");
}

function statBarColor(val: number): string {
  if (val >= 115) return "#38bdf8";
  if (val >= 90) return "#2ec46a";
  if (val >= 65) return "#f0b92b";
  return "#e65b46";
}

function formatEvsSpread(evs: [number, number, number, number, number, number]): string {
  const keys = ["hp", "atk", "def", "spa", "spd", "spe"];
  const parts: string[] = [];
  evs.forEach((val, idx) => {
    if (val > 0) {
      const lbl = idx === 0 ? t("hpUnit") : translateStat(keys[idx]);
      parts.push(`${val} ${lbl}`);
    }
  });
  return parts.join(" / ") || "—";
}

function formatCountdown(msLeft: number): string {
  const sec = Math.max(0, Math.ceil(msLeft / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatPokedollars(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString("fr-FR")} P$`;
}

function formatBattleFormatLabel(fmt?: DuelBattleFormat): string {
  if (fmt === "bss3v3") return t("ruleFormatBss3v3");
  if (fmt === "singles") return t("ruleFormatSingles");
  return t("ruleFormatDoubles");
}

function formatAcquisitionLabel(acq?: DuelAcquisitionMode): string {
  if (acq === "RANDOM") return t("ruleModeRandom");
  if (acq === "AUCTION") return t("ruleModeAuction");
  return t("ruleModeDraft");
}

function formatAcquisitionHint(acq: DuelAcquisitionMode): string {
  if (acq === "RANDOM") return t("ruleModeRandomHint");
  if (acq === "AUCTION") return t("ruleModeAuctionHint");
  return t("ruleModeDraftHint");
}

function getKitEffectiveDisplay(kit: SelectableKit, mon: RevealedPokemon, lang: "fr" | "en") {
  const isMega = Boolean(kit.megaAssets) && (kit.role === "MEGA" || Boolean(kit.megaForme));
  const isAlt = !isMega && Boolean(kit.altAssets);
  const baseName = lang === "fr" ? kit.sourceNameFr : kit.sourceNameEn;
  const suffix = kit.megaForme?.endsWith("-X")
    ? " X"
    : kit.megaForme?.endsWith("-Y")
      ? " Y"
      : kit.megaForme?.endsWith("-Z")
        ? " Z"
        : "";
  // Never prepend "Méga-" / "Mega " to Pokémon names in Team Builder (matches battle UI)
  const name = isMega ? `${baseName}${suffix}` : baseName;
  const png = isMega
    ? kit.megaAssets!.frontAtlasPng
    : isAlt
      ? kit.altAssets!.frontAtlasPng
      : kit.sourceAssets.frontAtlasPng;
  const json = isMega
    ? kit.megaAssets!.frontAtlasJson
    : isAlt
      ? kit.altAssets!.frontAtlasJson
      : kit.sourceAssets.frontAtlasJson;
  const types =
    isMega && kit.megaTypes?.length
      ? kit.megaTypes
      : isAlt && kit.altTypes?.length
        ? kit.altTypes
        : kit.sourceTypes?.length
          ? kit.sourceTypes
          : mon.types;
  const stats =
    isMega && kit.megaBaseStats
      ? kit.megaBaseStats
      : isAlt && kit.altBaseStats
        ? kit.altBaseStats
        : kit.sourceBaseStats ?? mon.baseStats;
  const ability = isMega && kit.megaAbility ? kit.megaAbility : kit.ability;
  return { isMega, isAlt, name, png, json, types, stats, ability };
}

interface DuelBuilderLocalState {
  roomCode: string;
  teamOrder: number[];
  selectedKitIds: string[];
  activePos: number;
  activeFilter: string;
}

export function renderDuelScreen(
  container: HTMLElement,
  user: UserProfile | null,
  onRequireLogin: () => void,
  onStartDuelBattle: (reveal: DraftRevealResponse) => void
): () => void {
  let rooms: DuelLobbyRoom[] = getLatestLobbyRooms();
  let activeRoom: DuelRoomState | null = getLatestDuelRoom();
  let errorMsg = "";
  let currentAudio: HTMLAudioElement | null = null;
  let activeAudioBtn: HTMLButtonElement | null = null;
  let countdownInterval: number | null = null;
  let builderState: DuelBuilderLocalState | null = null;
  let lastRevealedTurnKey = "";

  const stopAudio = () => {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    duckBgm(false);
    if (activeAudioBtn) {
      activeAudioBtn.classList.remove("bd-playing");
      activeAudioBtn.innerHTML = `${createPixelSpeakerSvg()} <span>${t("playCry")}</span>`;
      activeAudioBtn = null;
    }
  };

  const stopCountdown = () => {
    if (countdownInterval !== null) {
      window.clearInterval(countdownInterval);
      countdownInterval = null;
    }
  };

  const mountCountdownBadge = (deadlineAt: number | null): HTMLElement | null => {
    if (!deadlineAt) return null;
    const pill = document.createElement("span");
    pill.className = "bd-duel-timer-pill";
    const tick = () => {
      const left = deadlineAt - Date.now();
      pill.textContent = formatCountdown(left);
      pill.classList.toggle("bd-duel-timer-urgent", left <= 10_000);
    };
    tick();
    countdownInterval = window.setInterval(tick, 250);
    return pill;
  };

  const render = () => {
    stopAudio();
    stopCountdown();
    container.innerHTML = "";
    const lang = getLang();

    if (!user || !user.username) {
      const gate = document.createElement("section");
      gate.className = "bd-hero";
      gate.innerHTML = `
        <div>
          <h2>${t("duelsTitle")}</h2>
          <p>${t("signInRequiredDesc")}</p>
        </div>
      `;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bd-btn bd-btn-primary bd-btn-lg";
      btn.textContent = t("signInBtn");
      btn.addEventListener("click", () => {
        playSfx("select");
        onRequireLogin();
      });
      gate.appendChild(btn);
      container.appendChild(gate);
      return;
    }

    if (errorMsg) {
      const errBox = document.createElement("div");
      errBox.className = "bd-error-box";
      errBox.textContent = errorMsg;
      container.appendChild(errBox);
    }

    if (!activeRoom) {
      renderLobby(container, rooms);
      return;
    }

    if (activeRoom.phase === "WAITING") {
      renderWaitingRoom(container, activeRoom);
      return;
    }

    if (activeRoom.phase === "DRAFTING" && activeRoom.currentAuction) {
      renderAuctionRoom(container, activeRoom, lang);
      return;
    }

    if (activeRoom.phase === "DRAFTING" && activeRoom.currentTurn) {
      renderDraftingRoom(container, activeRoom, lang);
      return;
    }

    if (activeRoom.phase === "TEAM_BUILD") {
      if (activeRoom.myRole === "player" && activeRoom.myBuilderTeam) {
        renderDuelTeamBuilder(container, activeRoom, lang);
      } else {
        renderSpectatorMatchView(container, activeRoom, lang);
      }
      return;
    }

    if (activeRoom.phase === "BATTLING") {
      renderSpectatorMatchView(container, activeRoom, lang);
      return;
    }

    if (activeRoom.phase === "FINISHED") {
      renderFinishedRoom(container, activeRoom);
      return;
    }
  };

  const renderLobby = (host: HTMLElement, lobbyRooms: DuelLobbyRoom[]) => {
    // Top 2-Column Hub Deck: Create Duel (left) + Join by Code (right)
    const hubTop = document.createElement("section");
    hubTop.className = "bd-duel-hub-top";

    const createCard = document.createElement("div");
    createCard.className = "bd-duel-create-card";
    createCard.innerHTML = `
      <div class="bd-duel-create-copy">
        <h2>${t("duelsTitle")}</h2>
        <p>${t("duelsDesc")}</p>
      </div>
    `;
    const ctaRow = document.createElement("div");
    ctaRow.className = "bd-duel-cta-row";

    const createPubBtn = document.createElement("button");
    createPubBtn.type = "button";
    createPubBtn.className = "bd-btn bd-btn-primary";
    createPubBtn.textContent = t("createPublicDuel");
    createPubBtn.addEventListener("click", () => {
      playSfx("select");
      errorMsg = "";
      sendRealtime({ type: "duel:create", isPublic: true });
    });

    const createPrivBtn = document.createElement("button");
    createPrivBtn.type = "button";
    createPrivBtn.className = "bd-btn";
    createPrivBtn.textContent = t("createPrivateDuel");
    createPrivBtn.addEventListener("click", () => {
      playSfx("select");
      errorMsg = "";
      sendRealtime({ type: "duel:create", isPublic: false });
    });

    ctaRow.appendChild(createPubBtn);
    ctaRow.appendChild(createPrivBtn);
    createCard.appendChild(ctaRow);

    const joinCard = document.createElement("div");
    joinCard.className = "bd-duel-join-card";
    const joinForm = document.createElement("form");
    joinForm.className = "bd-duel-join-form";

    const lbl = document.createElement("div");
    lbl.className = "bd-duel-join-title";
    lbl.textContent = t("joinByCodeLabel");

    const codeInput = document.createElement("input");
    codeInput.type = "text";
    codeInput.className = "bd-input bd-code-input";
    codeInput.placeholder = "ABCDEF";
    codeInput.maxLength = 6;

    const joinBtnsRow = document.createElement("div");
    joinBtnsRow.className = "bd-duel-join-actions";

    const joinBtn = document.createElement("button");
    joinBtn.type = "submit";
    joinBtn.className = "bd-btn bd-btn-primary bd-btn-compact";
    joinBtn.textContent = t("joinBtn");

    const spectateCodeBtn = document.createElement("button");
    spectateCodeBtn.type = "button";
    spectateCodeBtn.className = "bd-btn bd-btn-compact";
    spectateCodeBtn.textContent = t("spectateBtn");
    spectateCodeBtn.addEventListener("click", () => {
      const code = codeInput.value.trim().toUpperCase();
      if (!code) return;
      playSfx("select");
      errorMsg = "";
      sendRealtime({ type: "duel:join", code, asSpectator: true });
    });

    joinForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const code = codeInput.value.trim().toUpperCase();
      if (!code) return;
      playSfx("select");
      errorMsg = "";
      sendRealtime({ type: "duel:join", code });
    });

    joinBtnsRow.appendChild(joinBtn);
    joinBtnsRow.appendChild(spectateCodeBtn);
    joinForm.appendChild(lbl);
    joinForm.appendChild(codeInput);
    joinForm.appendChild(joinBtnsRow);
    joinCard.appendChild(joinForm);

    hubTop.appendChild(createCard);
    hubTop.appendChild(joinCard);
    host.appendChild(hubTop);

    // Open Public Lobby Rooms
    const listSection = document.createElement("section");
    listSection.className = "bd-calendar-section";
    listSection.innerHTML = `
      <div class="bd-calendar-header">
        <h3>${t("openRoomsTitle")}</h3>
        <span class="bd-calendar-counter">${lobbyRooms.length}</span>
      </div>
    `;

    if (lobbyRooms.length === 0) {
      const emptyBox = document.createElement("div");
      emptyBox.className = "bd-duel-empty-box";
      emptyBox.appendChild(createPokeballIcon("EMPTY", 28));
      const empty = document.createElement("p");
      empty.className = "bd-duel-empty";
      empty.textContent = t("noOpenRooms");
      emptyBox.appendChild(empty);
      listSection.appendChild(emptyBox);
    } else {
      const list = document.createElement("div");
      list.className = "bd-duel-rooms-list";
      for (const rm of lobbyRooms) {
        const card = document.createElement("div");
        card.className = "bd-duel-room-card";

        const acqMode: DuelAcquisitionMode = rm.settings?.acquisitionMode ?? "DRAFT";
        const acqTag = formatAcquisitionLabel(acqMode);
        const fmtTag = formatBattleFormatLabel(rm.settings?.battleFormat);
        const boTag = rm.settings?.bo3 ? "Bo3" : "Bo1";
        const draftTag =
          acqMode !== "RANDOM" ? modeLabel(rm.settings?.draftMode ?? "RANDOM") : null;
        const isJoinable = rm.phase === "WAITING" && rm.playerCount < 2;
        const titleLine = rm.opponentUsername
          ? `${rm.hostUsername} vs ${rm.opponentUsername}`
          : rm.hostUsername;

        const left = document.createElement("div");
        left.className = "bd-duel-room-host";

        const avatarWell = document.createElement("div");
        avatarWell.className = "bd-room-list-avatar";
        avatarWell.appendChild(
          createAtlasPreviewCanvas(rm.hostAvatarPng, rm.hostAvatarJson, 46, false)
        );
        left.appendChild(avatarWell);

        const info = document.createElement("div");
        info.className = "bd-duel-room-info";

        const statusBadge = isJoinable
          ? `<span class="bd-room-status-pill bd-room-status-open">${t("roomStatusWaiting")}</span>`
          : `<span class="bd-room-status-pill bd-room-status-live">${t("roomStatusInProgress")}</span>`;

        const modeClass =
          acqMode === "RANDOM"
            ? "bd-room-tag-teal"
            : acqMode === "AUCTION"
              ? "bd-room-tag-gold"
              : "";

        const tagsHtml = [
          `<span class="bd-room-tag ${modeClass}">${acqTag}</span>`,
          `<span class="bd-room-tag">${fmtTag}</span>`,
          `<span class="bd-room-tag">${boTag}</span>`,
          draftTag ? `<span class="bd-room-tag">${draftTag}</span>` : "",
          `<span class="bd-room-tag bd-room-tag-code">${rm.code}</span>`,
          rm.spectatorCount > 0
            ? `<span class="bd-room-tag">${rm.spectatorCount} spec.</span>`
            : "",
        ]
          .filter(Boolean)
          .join("");

        info.innerHTML = `
          <div class="bd-duel-room-name">${titleLine} ${statusBadge}</div>
          <div class="bd-room-tags">${tagsHtml}</div>
        `;
        left.appendChild(info);

        const actions = document.createElement("div");
        actions.className = "bd-duel-room-actions";

        if (isJoinable) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "bd-btn bd-btn-primary bd-btn-compact";
          btn.textContent = t("joinBtn");
          btn.addEventListener("click", () => {
            playSfx("select");
            errorMsg = "";
            sendRealtime({ type: "duel:join", code: rm.code });
          });
          actions.appendChild(btn);
        }

        const specBtn = document.createElement("button");
        specBtn.type = "button";
        specBtn.className = "bd-btn bd-btn-compact";
        specBtn.textContent = t("spectateBtn");
        specBtn.addEventListener("click", () => {
          playSfx("select");
          errorMsg = "";
          sendRealtime({ type: "duel:join", code: rm.code, asSpectator: true });
        });
        actions.appendChild(specBtn);

        card.appendChild(left);
        card.appendChild(actions);
        list.appendChild(card);
      }
      listSection.appendChild(list);
    }

    host.appendChild(listSection);
  };

  // =========================================================================
  // Pre-Game Room Lobby: Matchup Stage + Shareable Code + Clean Rules Console
  // =========================================================================
  const renderWaitingRoom = (host: HTMLElement, room: DuelRoomState) => {
    const isHost = room.myRole === "player" && room.mySlotIdx === 0;
    const isJ2 = room.myRole === "player" && room.mySlotIdx === 1;
    const isSpectator = room.myRole === "spectator";
    const p1 = room.players[0];
    const p2 = room.players[1];
    const settings = room.settings;
    const curAcq: DuelAcquisitionMode = settings.acquisitionMode ?? "DRAFT";
    const inviteUrl = `${window.location.origin}${window.location.pathname}?duel=${room.code}`;

    const box = document.createElement("section");
    box.className = "bd-calendar-section bd-duel-room-lobby";

    // Top Header: Visibility Pill + Clickable Room Code + Leave
    const topBar = document.createElement("div");
    topBar.className = "bd-room-lobby-top";

    const inviteBlock = document.createElement("div");
    inviteBlock.className = "bd-invite-row";

    const visPill = document.createElement("span");
    visPill.className = `bd-room-vis-pill${room.isPublic ? " bd-room-vis-public" : ""}`;
    visPill.textContent = room.isPublic ? t("roomVisibilityPublic") : t("roomVisibilityPrivate");
    inviteBlock.appendChild(visPill);

    const codeLinkEl = document.createElement("a");
    codeLinkEl.href = inviteUrl;
    codeLinkEl.className = "bd-invite-code-pill";
    codeLinkEl.title = t("clickCodeToCopyLink");
    codeLinkEl.innerHTML = `${t("roomCodeLabel")}: <strong>${room.code}</strong>`;

    const feedbackEl = document.createElement("span");
    feedbackEl.className = "bd-invite-lbl";
    feedbackEl.textContent = t("clickCodeToCopyLink");

    let copiedTimer: number | null = null;
    codeLinkEl.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      playSfx("select");
      void navigator.clipboard?.writeText(inviteUrl);
      codeLinkEl.classList.add("bd-invite-code-copied");
      feedbackEl.classList.add("bd-invite-lbl-copied");
      feedbackEl.textContent = t("copiedLinkBtn");
      if (copiedTimer !== null) window.clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => {
        copiedTimer = null;
        codeLinkEl.classList.remove("bd-invite-code-copied");
        feedbackEl.classList.remove("bd-invite-lbl-copied");
        feedbackEl.textContent = t("clickCodeToCopyLink");
      }, 1600);
    });

    inviteBlock.appendChild(codeLinkEl);
    inviteBlock.appendChild(feedbackEl);

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
    leaveBtn.textContent = t("leaveRoomBtn");
    leaveBtn.addEventListener("click", () => {
      playSfx("select");
      sendRealtime({ type: "duel:leave" });
    });

    topBar.appendChild(inviteBlock);
    topBar.appendChild(leaveBtn);
    box.appendChild(topBar);

    // Matchup Players Stage: [J1]  VS  [J2]
    const matchup = document.createElement("div");
    matchup.className = "bd-room-matchup";

    const makePlayerCard = (
      pl: typeof p1 | null,
      slotLabel: string,
      isHostSlot: boolean,
      allowKick: boolean
    ) => {
      const card = document.createElement("div");
      card.className = `bd-room-player-card${pl ? " bd-room-player-filled" : ""}${
        isHostSlot ? " bd-room-player-host" : ""
      }`;

      const avatarWell = document.createElement("div");
      avatarWell.className = "bd-room-avatar-well";
      if (pl) {
        avatarWell.appendChild(createAtlasPreviewCanvas(pl.avatarPng, pl.avatarJson, 64, true));
      } else {
        avatarWell.appendChild(createPokeballIcon("EMPTY", 30));
      }
      card.appendChild(avatarWell);

      const meta = document.createElement("div");
      meta.className = "bd-room-player-meta";
      if (pl) {
        meta.innerHTML = `
          <div class="bd-room-player-slot${isHostSlot ? " bd-room-slot-host" : ""}">${slotLabel}</div>
          <div class="bd-room-player-name">${pl.username}</div>
        `;
      } else {
        meta.innerHTML = `
          <div class="bd-room-player-slot">${slotLabel}</div>
          <div class="bd-room-player-wait">${t("waitingOpponentTitle")}</div>
        `;
      }
      card.appendChild(meta);

      if (pl && allowKick) {
        const kickBtn = document.createElement("button");
        kickBtn.type = "button";
        kickBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
        kickBtn.textContent = t("kickBtn");
        kickBtn.addEventListener("click", () => {
          playSfx("error");
          sendRealtime({ type: "duel:kick", targetUserId: pl.userId });
        });
        card.appendChild(kickBtn);
      } else if (!pl && isSpectator) {
        const takeBtn = document.createElement("button");
        takeBtn.type = "button";
        takeBtn.className = "bd-btn bd-btn-primary bd-btn-compact";
        takeBtn.textContent = t("takePlayerSeatBtn");
        takeBtn.addEventListener("click", () => {
          playSfx("select");
          sendRealtime({ type: "duel:switch_role", role: "player" });
        });
        card.appendChild(takeBtn);
      }

      return card;
    };

    const vsBadge = document.createElement("div");
    vsBadge.className = "bd-room-vs-badge";
    vsBadge.textContent = "VS";

    matchup.appendChild(makePlayerCard(p1, t("hostTag"), true, false));
    matchup.appendChild(vsBadge);
    matchup.appendChild(makePlayerCard(p2, t("playerTwoTag"), false, isHost && Boolean(p2)));
    box.appendChild(matchup);

    // Compact Spectators Strip (always neat, only expands when spectators or role switch exist)
    const specBar = document.createElement("div");
    specBar.className = "bd-spectators-bar";
    const specHead = document.createElement("div");
    specHead.className = "bd-spectators-head";
    specHead.innerHTML = `<span class="bd-spectators-title">${t("spectatorsTitle")} (${room.spectators.length})</span>`;

    if (isJ2) {
      const toSpecBtn = document.createElement("button");
      toSpecBtn.type = "button";
      toSpecBtn.className = "bd-btn bd-btn-compact";
      toSpecBtn.textContent = t("switchToSpectatorBtn");
      toSpecBtn.addEventListener("click", () => {
        playSfx("select");
        sendRealtime({ type: "duel:switch_role", role: "spectator" });
      });
      specHead.appendChild(toSpecBtn);
    }
    specBar.appendChild(specHead);

    if (room.spectators.length > 0) {
      const specList = document.createElement("div");
      specList.className = "bd-spectators-list";
      for (const sp of room.spectators) {
        const chip = document.createElement("div");
        chip.className = "bd-spectator-chip";
        chip.appendChild(createAtlasPreviewCanvas(sp.avatarPng, sp.avatarJson, 26, false));
        const nm = document.createElement("span");
        nm.textContent = sp.username;
        chip.appendChild(nm);
        if (isHost) {
          const kb = document.createElement("button");
          kb.type = "button";
          kb.className = "bd-spec-kick-btn";
          kb.textContent = t("kickBtn");
          kb.addEventListener("click", () => {
            playSfx("error");
            sendRealtime({ type: "duel:kick", targetUserId: sp.userId });
          });
          chip.appendChild(kb);
        }
        specList.appendChild(chip);
      }
      specBar.appendChild(specList);
    }
    box.appendChild(specBar);

    // Live Room Rules Console
    const rulesBox = document.createElement("div");
    rulesBox.className = "bd-rules-panel";
    rulesBox.innerHTML = `
      <div class="bd-rules-header">
        <h3>${t("roomRulesTitle")}</h3>
        ${!isHost ? `<span class="bd-rules-readonly">${t("hostOnlyRulesHint")}</span>` : ""}
      </div>
    `;

    const rulesGrid = document.createElement("div");
    rulesGrid.className = "bd-rules-grid";

    const sendSetting = (patch: Record<string, unknown>) => {
      if (!isHost) return;
      playSfx("select");
      sendRealtime({ type: "duel:update_settings", settings: patch });
    };

    // 1. Selection Mode (Starters / Enchères / Aléatoire) — Full Width Highlight Row
    const acqField = document.createElement("div");
    acqField.className = "bd-rule-item bd-rule-item-wide bd-rule-item-featured";
    acqField.innerHTML = `
      <div class="bd-rule-head-line">
        <span class="bd-rule-label">${t("ruleAcquisitionLabel")}</span>
        <span class="bd-rule-hint">${formatAcquisitionHint(curAcq)}</span>
      </div>
    `;
    const acqBtns = document.createElement("div");
    acqBtns.className = "bd-rule-seg";
    (
      [
        ["DRAFT", t("ruleModeDraft")],
        ["AUCTION", t("ruleModeAuction")],
        ["RANDOM", t("ruleModeRandom")],
      ] as [DuelAcquisitionMode, string][]
    ).forEach(([val, lbl]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.disabled = !isHost;
      b.className = `bd-rule-opt${curAcq === val ? " bd-rule-opt-active" : ""}`;
      b.textContent = lbl;
      b.addEventListener("click", () => sendSetting({ acquisitionMode: val }));
      acqBtns.appendChild(b);
    });
    acqField.appendChild(acqBtns);
    rulesGrid.appendChild(acqField);

    // 2. Clue Type — ONLY shown for Starters & Enchères (hidden in Aléatoire!)
    if (curAcq !== "RANDOM") {
      const draftField = document.createElement("div");
      draftField.className = "bd-rule-item bd-rule-item-wide";
      draftField.innerHTML = `<span class="bd-rule-label">${
        curAcq === "AUCTION" ? t("ruleClueTypeLabel") : t("ruleDraftModeLabel")
      }</span>`;
      const draftBtns = document.createElement("div");
      draftBtns.className = "bd-rule-seg";
      (
        [
          ["RANDOM", t("ruleDraftRandom")],
          ["EGG_COLORS", t("duelModeEgg")],
          ["POKEDEX_DESC", t("duelModeDesc")],
          ["CRY", t("duelModeCry")],
          ["MOVESET", t("duelModeMoveset")],
          ["ABILITY", t("duelModeAbility")],
        ] as [DuelDraftModeSetting, string][]
      ).forEach(([val, lbl]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.disabled = !isHost;
        b.className = `bd-rule-opt${settings.draftMode === val ? " bd-rule-opt-active" : ""}`;
        b.textContent = lbl;
        b.addEventListener("click", () => sendSetting({ draftMode: val }));
        draftBtns.appendChild(b);
      });
      draftField.appendChild(draftBtns);
      rulesGrid.appendChild(draftField);
    }

    // 3. Battle Format (2v2 Doubles 6v6 / 1v1 Singles 6v6 / Battle Stadium Singles 3v3)
    const fmtField = document.createElement("div");
    fmtField.className = "bd-rule-item";
    fmtField.innerHTML = `<span class="bd-rule-label">${t("ruleFormatLabel")}</span>`;
    const fmtBtns = document.createElement("div");
    fmtBtns.className = "bd-rule-seg";
    (
      [
        ["doubles", t("ruleFormatDoubles")],
        ["singles", t("ruleFormatSingles")],
        ["bss3v3", t("ruleFormatBss3v3")],
      ] as [DuelBattleFormat, string][]
    ).forEach(([val, lbl]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.disabled = !isHost;
      b.className = `bd-rule-opt${settings.battleFormat === val ? " bd-rule-opt-active" : ""}`;
      b.textContent = lbl;
      b.addEventListener("click", () => sendSetting({ battleFormat: val }));
      fmtBtns.appendChild(b);
    });
    fmtField.appendChild(fmtBtns);
    rulesGrid.appendChild(fmtField);

    // 4. Match Series (Bo1 / Bo3)
    const boField = document.createElement("div");
    boField.className = "bd-rule-item";
    boField.innerHTML = `<span class="bd-rule-label">${t("ruleSeriesLabel")}</span>`;
    const boBtns = document.createElement("div");
    boBtns.className = "bd-rule-seg";
    (
      [
        [false, t("ruleBo1")],
        [true, t("ruleBo3")],
      ] as [boolean, string][]
    ).forEach(([val, lbl]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.disabled = !isHost;
      b.className = `bd-rule-opt${settings.bo3 === val ? " bd-rule-opt-active" : ""}`;
      b.textContent = lbl;
      b.addEventListener("click", () => sendSetting({ bo3: val }));
      boBtns.appendChild(b);
    });
    boField.appendChild(boBtns);
    rulesGrid.appendChild(boField);

    // 5. Turn Timer (Off / 30s / 45s / 60s / 90s)
    const timerField = document.createElement("div");
    timerField.className = "bd-rule-item";
    timerField.innerHTML = `<span class="bd-rule-label">${t("ruleTimerLabel")}</span>`;
    const timerBtns = document.createElement("div");
    timerBtns.className = "bd-rule-seg";
    (
      [
        [0, t("ruleTimerOff")],
        [30, "30s"],
        [45, "45s"],
        [60, "60s"],
        [90, "90s"],
      ] as [number, string][]
    ).forEach(([val, lbl]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.disabled = !isHost;
      b.className = `bd-rule-opt${settings.turnTimerSeconds === val ? " bd-rule-opt-active" : ""}`;
      b.textContent = lbl;
      b.addEventListener("click", () => sendSetting({ turnTimerSeconds: val }));
      timerBtns.appendChild(b);
    });
    timerField.appendChild(timerBtns);
    rulesGrid.appendChild(timerField);

    // 6. Shared Battle Music selector
    const bgmField = document.createElement("div");
    bgmField.className = "bd-rule-item";
    bgmField.innerHTML = `<span class="bd-rule-label">${t("ruleBgmLabel")}</span>`;
    const bgmSelect = document.createElement("select");
    bgmSelect.className = "bd-select";
    bgmSelect.disabled = !isHost;
    const randOpt = document.createElement("option");
    randOpt.value = "random";
    randOpt.textContent = t("ruleBgmRandom");
    bgmSelect.appendChild(randOpt);
    for (const tr of getBattleBgmPool()) {
      const opt = document.createElement("option");
      opt.value = tr.file;
      opt.textContent = tr.title;
      bgmSelect.appendChild(opt);
    }
    bgmSelect.value = settings.bgmTrack || "random";
    bgmSelect.addEventListener("change", () => {
      sendSetting({ bgmTrack: bgmSelect.value });
    });
    bgmField.appendChild(bgmSelect);
    rulesGrid.appendChild(bgmField);

    rulesBox.appendChild(rulesGrid);
    box.appendChild(rulesBox);

    // Launch Footer
    const launchBar = document.createElement("div");
    launchBar.className = "bd-room-launch-bar";
    if (isHost) {
      const startBtn = document.createElement("button");
      startBtn.type = "button";
      startBtn.className = "bd-btn bd-btn-primary bd-btn-lg";
      startBtn.disabled = !p2;
      startBtn.textContent = p2 ? t("startDuelBtn") : t("waitingOpponentTitle");
      startBtn.addEventListener("click", () => {
        playSfx("menu_open");
        sendRealtime({ type: "duel:start" });
      });
      launchBar.appendChild(startBtn);
    } else {
      const waitTxt = document.createElement("div");
      waitTxt.className = "bd-room-wait-pill";
      waitTxt.textContent = t("waitingHostStart");
      launchBar.appendChild(waitTxt);
    }
    box.appendChild(launchBar);

    host.appendChild(box);
  };

  // =========================================================================
  // Live Auction ("Enchères") Mode: 10 000 P$ Budget, Forced Opening Bid, Raise/Pass
  // =========================================================================
  const renderAuctionRoom = (host: HTMLElement, room: DuelRoomState, lang: "fr" | "en") => {
    const auc = room.currentAuction!;
    const p1 = room.players[0];
    const p2 = room.players[1]!;
    const leader = room.players[auc.highestBidderSlot]!;
    const activeBidder = auc.activeBidderSlot !== null ? room.players[auc.activeBidderSlot]! : null;
    const isSold = auc.revealPending && auc.soldToSlot !== null;
    const isSpectator = room.myRole === "spectator";
    const cand = auc.candidate;

    if (isSold && cand.reveal) {
      const revKey = `${room.code}:auc:${auc.lotIndex}:${auc.soldToSlot}`;
      if (revKey !== lastRevealedTurnKey) {
        lastRevealedTurnKey = revKey;
        if (auc.mode === "EGG_COLORS") playSfx("egg_hatch");
        else playSfx("victory");
        if (cand.reveal.assets.cry) {
          playCryAudio(`.${cand.reveal.assets.cry}`, 0.3);
        }
      }
    }

    const header = document.createElement("section");
    header.className = "bd-draft-banner bd-duel-draft-header";

    const buildAuctionPlayerStrip = (pl: typeof p1, slotIdx: 0 | 1) => {
      const isActive = !isSold && auc.activeBidderSlot === slotIdx;
      const isLeading = auc.highestBidderSlot === slotIdx;
      const isMe = room.myRole === "player" && room.mySlotIdx === slotIdx;
      const wrap = document.createElement("div");
      wrap.className = `bd-duel-player-strip${isActive ? " bd-duel-player-active" : ""}${
        isLeading ? " bd-auction-leader-strip" : ""
      }`;

      const top = document.createElement("div");
      top.className = "bd-duel-player-id";
      top.appendChild(createAtlasPreviewCanvas(pl.avatarPng, pl.avatarJson, 38, isActive));
      const metaCol = document.createElement("div");
      metaCol.className = "bd-auction-player-meta";
      const nm = document.createElement("span");
      nm.className = "bd-duel-player-name";
      nm.textContent = isMe ? `${pl.username} (${t("playerLabel")})` : pl.username;
      const budgetPill = document.createElement("span");
      budgetPill.className = "bd-pokedollar-pill";
      budgetPill.textContent = formatPokedollars(pl.budget ?? 10000);
      metaCol.appendChild(nm);
      metaCol.appendChild(budgetPill);
      top.appendChild(metaCol);
      wrap.appendChild(top);

      const tray = document.createElement("div");
      tray.className = "bd-starter-tray bd-duel-tray";
      const totalSlots = room.totalRounds || 6;
      for (let i = 0; i < totalSlots; i++) {
        const slot = document.createElement("div");
        slot.className = "bd-tray-slot bd-duel-tray-slot";
        const picked = pl.picks[i];
        if (picked) {
          slot.title = lang === "fr" ? picked.nameFr : picked.nameEn;
          slot.appendChild(
            createAtlasPreviewCanvas(
              picked.assets.frontAtlasPng,
              picked.assets.frontAtlasJson,
              30,
              false
            )
          );
        } else {
          slot.appendChild(createPokeballIcon("EMPTY", 20));
        }
        tray.appendChild(slot);
      }
      wrap.appendChild(tray);
      return wrap;
    };

    const centerMeta = document.createElement("div");
    centerMeta.className = "bd-duel-round-meta";
    centerMeta.innerHTML = `
      <div class="bd-banner-title">${t("auctionLotHeader", {
        cur: auc.lotIndex + 1,
        total: auc.totalLots,
      })}</div>
      <span class="bd-duel-mode-pill">${modeLabel(auc.mode)}</span>
      ${isSpectator ? `<span class="bd-spectator-pill">${t("spectatorBadge")}</span>` : ""}
    `;
    const cdPill = mountCountdownBadge(room.turnDeadlineAt);
    if (cdPill) centerMeta.appendChild(cdPill);

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
    leaveBtn.textContent = t("leaveRoomBtn");
    leaveBtn.addEventListener("click", () => {
      playSfx("select");
      sendRealtime({ type: "duel:leave" });
    });
    centerMeta.appendChild(leaveBtn);

    header.appendChild(buildAuctionPlayerStrip(p1, 0));
    header.appendChild(centerMeta);
    header.appendChild(buildAuctionPlayerStrip(p2, 1));
    host.appendChild(header);

    // Dialogue prompt
    const dialogue = document.createElement("section");
    dialogue.className = "bd-rpg-dialogue";
    if (isSold && auc.soldToSlot !== null) {
      const winner = room.players[auc.soldToSlot]!;
      const monName = cand.reveal ? (lang === "fr" ? cand.reveal.nameFr : cand.reveal.nameEn) : "???";
      dialogue.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("auctionSoldBanner", {
        name: winner.username,
        mon: monName,
        amount: Math.round(auc.soldPrice ?? auc.currentBid).toLocaleString("fr-FR"),
      })}`;
    } else if (auc.isMyTurn) {
      dialogue.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("auctionYourTurnBid", {
        amount: auc.currentBid.toLocaleString("fr-FR"),
        leader: leader.username,
      })}`;
    } else {
      dialogue.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("auctionWaitingBid", {
        name: activeBidder?.username || "?",
        amount: auc.currentBid.toLocaleString("fr-FR"),
        leader: leader.username,
      })}`;
    }
    host.appendChild(dialogue);

    // Main Auction Stage: Left = Mystery Lot Pedestal | Right = Live Bidding Console
    const stage = document.createElement("section");
    stage.className = "bd-starter-table bd-auction-stage";

    const lotCard = document.createElement("div");
    lotCard.className = `bd-starter-pedestal bd-auction-lot-card${
      isSold ? " bd-pedestal-chosen bd-reveal-pop" : ""
    }`;

    if (isSold) {
      const badge = document.createElement("div");
      badge.className = "bd-reveal-badge bd-badge-chosen";
      badge.textContent = t("auctionSoldBadge", {
        amount: Math.round(auc.soldPrice ?? auc.currentBid).toLocaleString("fr-FR"),
      });
      lotCard.appendChild(badge);
    } else {
      const head = document.createElement("div");
      head.className = "bd-pedestal-head";
      head.appendChild(createPokeballIcon("POKE_BALL", 18));
      const numSpan = document.createElement("span");
      numSpan.textContent = `Lot #${auc.lotIndex + 1}`;
      head.appendChild(numSpan);
      if (isSpectator) {
        const spTag = document.createElement("span");
        spTag.className = "bd-spectator-pill";
        spTag.textContent = t("duelSpectatorAnswerTag");
        head.appendChild(spTag);
      }
      lotCard.appendChild(head);
    }

    if (!isSold) {
      const clueWrap = document.createElement("div");
      clueWrap.className = "bd-duel-clue-block";

      if (auc.mode === "EGG_COLORS" && cand.dominantColors) {
        const eggHolder = document.createElement("div");
        eggHolder.className = "bd-pedestal-visual";
        eggHolder.appendChild(createEggClueEl(cand.dominantColors, isSpectator ? 2 : 3));
        clueWrap.appendChild(eggHolder);
      } else if (auc.mode === "POKEDEX_DESC") {
        if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
        const desc = lang === "en" ? cand.descriptionEn : cand.descriptionFr;
        if (desc) {
          const quote = document.createElement("div");
          quote.className = "bd-pokedex-quote";
          quote.innerHTML = `
            <span class="bd-pokedex-version">${desc.version}</span>
            <span>"${desc.text}"</span>
          `;
          clueWrap.appendChild(quote);
        }
      } else if (auc.mode === "MOVESET") {
        if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
        if (cand.moves && cand.moves.length > 0) {
          clueWrap.appendChild(createMovesetClueEl(cand.moves));
        }
      } else if (auc.mode === "ABILITY") {
        if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
        if (cand.abilities && cand.abilities.length > 0) {
          clueWrap.appendChild(createAbilitiesClueEl(cand.abilities));
        }
      } else if (auc.mode === "CRY") {
        if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
        if (cand.cryUrl) {
          const playBtn = document.createElement("button");
          playBtn.type = "button";
          playBtn.className = "bd-cry-btn";
          playBtn.innerHTML = `${createPixelSpeakerSvg()} <span>${t("playCry")}</span>`;
          playBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const wasSame = activeAudioBtn === playBtn;
            stopAudio();
            if (wasSame) return;

            const audio = new Audio(apiAssetUrl(cand.cryUrl!));
            currentAudio = audio;
            activeAudioBtn = playBtn;
            duckBgm(true);
            playBtn.classList.add("bd-playing");
            playBtn.innerHTML = `${createPixelSpeakerSvg()} <span>${t("playingCry")}</span>`;

            audio.addEventListener("ended", () => {
              if (activeAudioBtn === playBtn) stopAudio();
            });
            audio.addEventListener("error", () => {
              if (activeAudioBtn === playBtn) stopAudio();
            });
            void audio.play().catch(() => {
              if (activeAudioBtn === playBtn) stopAudio();
            });
          });
          clueWrap.appendChild(playBtn);
        }
      }

      lotCard.appendChild(clueWrap);
    }

    if (cand.reveal) {
      const rev = cand.reveal;
      const ansWrap = document.createElement("div");
      ansWrap.className = isSpectator && !isSold ? "bd-spectator-answer-box" : "bd-reveal-answer-box";

      const spriteFrame = document.createElement("div");
      spriteFrame.className = isSpectator && !isSold ? "bd-spectator-stage" : "bd-pedestal-stage";
      spriteFrame.appendChild(
        createAtlasPreviewCanvas(
          rev.assets.frontAtlasPng,
          rev.assets.frontAtlasJson,
          isSpectator && !isSold ? 76 : 112,
          true
        )
      );
      ansWrap.appendChild(spriteFrame);

      const nameEl = document.createElement("div");
      nameEl.className = isSpectator && !isSold ? "bd-spectator-name" : "bd-starter-name";
      nameEl.textContent = lang === "fr" ? rev.nameFr : rev.nameEn;
      ansWrap.appendChild(nameEl);

      const types = document.createElement("div");
      types.className = "bd-type-pills";
      for (const tp of rev.types) {
        const pill = document.createElement("span");
        pill.className = "bd-type-pill";
        pill.style.backgroundColor = TYPE_COLORS[tp] ?? "#555";
        pill.textContent = translateType(tp);
        types.appendChild(pill);
      }
      ansWrap.appendChild(types);
      lotCard.appendChild(ansWrap);
    }

    // Right Column: Bidding Console
    const consoleBox = document.createElement("div");
    consoleBox.className = "bd-auction-console";

    const bidBoard = document.createElement("div");
    bidBoard.className = "bd-auction-bid-board";
    bidBoard.innerHTML = `
      <div class="bd-auction-bid-lbl">${t("auctionCurrentBidLabel")}</div>
      <div class="bd-auction-bid-val">${formatPokedollars(auc.currentBid)}</div>
      <div class="bd-auction-bid-leader">${t("auctionLeadingBy", { name: leader.username })}</div>
    `;
    consoleBox.appendChild(bidBoard);

    // Bid History Ticker
    const histList = document.createElement("div");
    histList.className = "bd-auction-history";
    for (const h of [...auc.bidHistory].reverse().slice(0, 6)) {
      const row = document.createElement("div");
      row.className = "bd-auction-hist-row";
      row.innerHTML = `
        <span>${h.username}${h.isOpening ? ` <small class="bd-auction-open-tag">${t("auctionForcedTag")}</small>` : ""}</span>
        <strong>${formatPokedollars(h.amount)}</strong>
      `;
      histList.appendChild(row);
    }
    consoleBox.appendChild(histList);

    // Controls: Raise / Custom / Pass (when active bidder) OR Next Lot (when sold)
    if (isSold && room.myRole === "player") {
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "bd-btn bd-btn-primary bd-btn-lg";
      nextBtn.textContent = t("auctionNextLotBtn");
      nextBtn.addEventListener("click", () => {
        playSfx("select");
        sendRealtime({ type: "duel:next_turn" });
      });
      consoleBox.appendChild(nextBtn);
    } else if (!isSold && auc.isMyTurn) {
      const hint = document.createElement("div");
      hint.className = "bd-auction-max-hint";
      hint.textContent = t("auctionMaxBidHint", {
        max: auc.myMaxBid.toLocaleString("fr-FR"),
        min: auc.startingBid.toLocaleString("fr-FR"),
      });
      consoleBox.appendChild(hint);

      const quickRow = document.createElement("div");
      quickRow.className = "bd-auction-quick-grid";
      for (const inc of [100, 250, 500, 1000]) {
        const targetAmt = auc.currentBid + inc;
        const qBtn = document.createElement("button");
        qBtn.type = "button";
        qBtn.className = "bd-btn bd-btn-primary";
        qBtn.disabled = targetAmt > auc.myMaxBid;
        qBtn.innerHTML = `+${inc}<small>${formatPokedollars(targetAmt)}</small>`;
        qBtn.addEventListener("click", () => {
          playSfx("select");
          sendRealtime({ type: "duel:bid", amount: targetAmt });
        });
        quickRow.appendChild(qBtn);
      }
      consoleBox.appendChild(quickRow);

      const customForm = document.createElement("form");
      customForm.className = "bd-auction-custom-form";
      const amtInput = document.createElement("input");
      amtInput.type = "number";
      amtInput.className = "bd-input bd-auction-input";
      amtInput.min = String(auc.minNextBid);
      amtInput.max = String(auc.myMaxBid);
      amtInput.step = String(auc.minIncrement);
      amtInput.value = String(Math.min(auc.minNextBid, auc.myMaxBid));
      amtInput.disabled = auc.myMaxBid < auc.minNextBid;

      const bidBtn = document.createElement("button");
      bidBtn.type = "submit";
      bidBtn.className = "bd-btn bd-btn-primary";
      bidBtn.textContent = t("auctionBidBtn");
      bidBtn.disabled = auc.myMaxBid < auc.minNextBid;

      customForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const val = Number(amtInput.value);
        if (!Number.isFinite(val)) return;
        playSfx("select");
        sendRealtime({ type: "duel:bid", amount: val });
      });

      customForm.appendChild(amtInput);
      customForm.appendChild(bidBtn);
      consoleBox.appendChild(customForm);

      const passBtn = document.createElement("button");
      passBtn.type = "button";
      passBtn.className = "bd-btn bd-btn-danger";
      passBtn.style.width = "100%";
      passBtn.textContent = t("auctionPassBtn");
      passBtn.addEventListener("click", () => {
        playSfx("error");
        sendRealtime({ type: "duel:pass" });
      });
      consoleBox.appendChild(passBtn);
    }

    stage.appendChild(lotCard);
    stage.appendChild(consoleBox);
    host.appendChild(stage);
  };

  const renderDraftingRoom = (host: HTMLElement, room: DuelRoomState, lang: "fr" | "en") => {
    const turn = room.currentTurn!;
    const p1 = room.players[0];
    const p2 = room.players[1]!;
    const picker = room.players[turn.pickerSlot]!;

    if (turn.revealPending && turn.chosenChoiceIndex !== null) {
      const revKey = `${room.code}:${turn.turnIndex}:${turn.chosenChoiceIndex}`;
      if (revKey !== lastRevealedTurnKey) {
        lastRevealedTurnKey = revKey;
        const chosenCand = turn.candidates.find((c) => c.choiceIndex === turn.chosenChoiceIndex);
        if (turn.mode === "EGG_COLORS") playSfx("egg_hatch");
        if (chosenCand?.reveal?.assets.cry) {
          playCryAudio(`.${chosenCand.reveal.assets.cry}`, 0.3);
        }
      }
    }

    const header = document.createElement("section");
    header.className = "bd-draft-banner bd-duel-draft-header";

    const buildPlayerHeader = (pl: typeof p1, isActive: boolean, isMe: boolean) => {
      const wrap = document.createElement("div");
      wrap.className = `bd-duel-player-strip${isActive ? " bd-duel-player-active" : ""}`;

      const top = document.createElement("div");
      top.className = "bd-duel-player-id";
      top.appendChild(createAtlasPreviewCanvas(pl.avatarPng, pl.avatarJson, 38, isActive));
      const nm = document.createElement("span");
      nm.className = "bd-duel-player-name";
      nm.textContent = isMe ? `${pl.username} (${t("playerLabel")})` : pl.username;
      top.appendChild(nm);
      wrap.appendChild(top);

      const tray = document.createElement("div");
      tray.className = "bd-starter-tray bd-duel-tray";
      const totalSlots = room.totalRounds || turn.totalRounds || 6;
      for (let i = 0; i < totalSlots; i++) {
        const slot = document.createElement("div");
        slot.className = `bd-tray-slot bd-duel-tray-slot${
          isActive && i === pl.picks.length ? " bd-tray-current" : ""
        }`;
        const picked = pl.picks[i];
        if (picked) {
          slot.title = lang === "fr" ? picked.nameFr : picked.nameEn;
          slot.appendChild(
            createAtlasPreviewCanvas(
              picked.assets.frontAtlasPng,
              picked.assets.frontAtlasJson,
              30,
              false
            )
          );
        } else {
          slot.appendChild(createPokeballIcon("EMPTY", 20));
        }
        tray.appendChild(slot);
      }
      wrap.appendChild(tray);
      return wrap;
    };

    const centerMeta = document.createElement("div");
    centerMeta.className = "bd-duel-round-meta";
    centerMeta.innerHTML = `
      <div class="bd-banner-title">${t("duelRoundHeader", {
        cur: turn.roundIndex + 1,
        total: turn.totalRounds,
      })}</div>
      <span class="bd-duel-mode-pill">${modeLabel(turn.mode)}</span>
      ${room.myRole === "spectator" ? `<span class="bd-spectator-pill">${t("spectatorBadge")}</span>` : ""}
    `;
    const cdPill = mountCountdownBadge(room.turnDeadlineAt);
    if (cdPill) centerMeta.appendChild(cdPill);

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
    leaveBtn.textContent = t("leaveRoomBtn");
    leaveBtn.addEventListener("click", () => {
      playSfx("select");
      sendRealtime({ type: "duel:leave" });
    });
    centerMeta.appendChild(leaveBtn);

    header.appendChild(
      buildPlayerHeader(p1, turn.pickerSlot === 0, room.myRole === "player" && room.mySlotIdx === 0)
    );
    header.appendChild(centerMeta);
    header.appendChild(
      buildPlayerHeader(p2, turn.pickerSlot === 1, room.myRole === "player" && room.mySlotIdx === 1)
    );
    host.appendChild(header);

    const dialogue = document.createElement("section");
    dialogue.className = "bd-rpg-dialogue";
    const pickNum = turn.roundIndex + 1;
    if (turn.revealPending && turn.chosenChoiceIndex !== null) {
      const chosen = turn.candidates.find((c) => c.choiceIndex === turn.chosenChoiceIndex)?.reveal;
      const monName = chosen ? (lang === "fr" ? chosen.nameFr : chosen.nameEn) : "???";
      dialogue.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("duelRevealTurn", {
        name: picker.username,
        mon: monName,
      })}`;
    } else if (turn.isMyTurn) {
      dialogue.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("duelYourTurn", {
        n: pickNum,
      })}`;
    } else {
      dialogue.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("duelWatchingTurn", {
        name: picker.username,
        n: pickNum,
      })}`;
    }
    host.appendChild(dialogue);

    const tableWrap = document.createElement("section");
    tableWrap.className = `bd-starter-table${!turn.isMyTurn ? " bd-duel-spectator-table" : ""}`;

    const poolGrid = document.createElement("div");
    poolGrid.className = "bd-pool-grid";

    for (const cand of turn.candidates) {
      const isRevealMode = turn.revealPending && turn.chosenChoiceIndex !== null;
      const isChosen = isRevealMode && turn.chosenChoiceIndex === cand.choiceIndex;
      const isSpectator = !turn.isMyTurn && !isRevealMode;
      const canClick = turn.isMyTurn && !isRevealMode;

      const card = document.createElement("div");
      card.className = `bd-starter-pedestal${canClick ? " bd-pedestal-selectable" : ""}${
        isRevealMode
          ? isChosen
            ? " bd-pedestal-chosen bd-reveal-pop"
            : " bd-pedestal-missed"
          : ""
      }`;

      if (isRevealMode) {
        const badge = document.createElement("div");
        badge.className = `bd-reveal-badge ${isChosen ? "bd-badge-chosen" : "bd-badge-missed"}`;
        badge.textContent = isChosen ? t("chosenBadge") : t("missedBadge");
        card.appendChild(badge);
      } else {
        const head = document.createElement("div");
        head.className = "bd-pedestal-head";
        head.appendChild(createPokeballIcon("POKE_BALL", 18));
        const numSpan = document.createElement("span");
        numSpan.textContent = `No.${cand.choiceIndex + 1}`;
        head.appendChild(numSpan);
        if (isSpectator) {
          const spTag = document.createElement("span");
          spTag.className = "bd-spectator-pill";
          spTag.textContent = t("duelSpectatorAnswerTag");
          head.appendChild(spTag);
        }
        card.appendChild(head);
      }

      if (!isRevealMode) {
        const clueWrap = document.createElement("div");
        clueWrap.className = "bd-duel-clue-block";

        if (turn.mode === "EGG_COLORS" && cand.dominantColors) {
          const eggHolder = document.createElement("div");
          eggHolder.className = "bd-pedestal-visual";
          eggHolder.appendChild(createEggClueEl(cand.dominantColors, isSpectator ? 2 : 3));
          clueWrap.appendChild(eggHolder);
        } else if (turn.mode === "POKEDEX_DESC") {
          if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
          const desc = lang === "en" ? cand.descriptionEn : cand.descriptionFr;
          if (desc) {
            const quote = document.createElement("div");
            quote.className = "bd-pokedex-quote";
            quote.innerHTML = `
              <span class="bd-pokedex-version">${desc.version}</span>
              <span>"${desc.text}"</span>
            `;
            clueWrap.appendChild(quote);
          }
        } else if (turn.mode === "MOVESET") {
          if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
          if (cand.moves && cand.moves.length > 0) {
            clueWrap.appendChild(createMovesetClueEl(cand.moves));
          }
        } else if (turn.mode === "ABILITY") {
          if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
          if (cand.abilities && cand.abilities.length > 0) {
            clueWrap.appendChild(createAbilitiesClueEl(cand.abilities));
          }
        } else if (turn.mode === "CRY") {
          if (!isSpectator) clueWrap.appendChild(createMysterySubstitute());
          if (cand.cryUrl) {
            const playBtn = document.createElement("button");
            playBtn.type = "button";
            playBtn.className = "bd-cry-btn";
            playBtn.innerHTML = `${createPixelSpeakerSvg()} <span>${t("playCry")}</span>`;
            playBtn.addEventListener("click", (ev) => {
              ev.stopPropagation();
              const wasSame = activeAudioBtn === playBtn;
              stopAudio();
              if (wasSame) return;

              const audio = new Audio(apiAssetUrl(cand.cryUrl!));
              currentAudio = audio;
              activeAudioBtn = playBtn;
              duckBgm(true);
              playBtn.classList.add("bd-playing");
              playBtn.innerHTML = `${createPixelSpeakerSvg()} <span>${t("playingCry")}</span>`;

              audio.addEventListener("ended", () => {
                if (activeAudioBtn === playBtn) stopAudio();
              });
              audio.addEventListener("error", () => {
                if (activeAudioBtn === playBtn) stopAudio();
              });
              void audio.play().catch(() => {
                if (activeAudioBtn === playBtn) stopAudio();
              });
            });
            clueWrap.appendChild(playBtn);
          }
        }

        card.appendChild(clueWrap);
      }

      if (cand.reveal) {
        const rev = cand.reveal;
        const ansWrap = document.createElement("div");
        ansWrap.className = isSpectator ? "bd-spectator-answer-box" : "bd-reveal-answer-box";

        const spriteFrame = document.createElement("div");
        spriteFrame.className = isSpectator ? "bd-spectator-stage" : "bd-pedestal-stage";
        spriteFrame.appendChild(
          createAtlasPreviewCanvas(
            rev.assets.frontAtlasPng,
            rev.assets.frontAtlasJson,
            isSpectator ? 74 : 104,
            isChosen || isSpectator
          )
        );
        ansWrap.appendChild(spriteFrame);

        const nameEl = document.createElement("div");
        nameEl.className = isSpectator ? "bd-spectator-name" : "bd-starter-name";
        nameEl.textContent = lang === "fr" ? rev.nameFr : rev.nameEn;
        ansWrap.appendChild(nameEl);

        const types = document.createElement("div");
        types.className = "bd-type-pills";
        for (const tp of rev.types) {
          const pill = document.createElement("span");
          pill.className = "bd-type-pill";
          pill.style.backgroundColor = TYPE_COLORS[tp] ?? "#555";
          pill.textContent = translateType(tp);
          types.appendChild(pill);
        }
        ansWrap.appendChild(types);
        card.appendChild(ansWrap);
      }

      if (canClick) {
        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = "bd-btn bd-btn-primary";
        pickBtn.style.marginTop = "auto";
        pickBtn.style.width = "100%";
        pickBtn.textContent = t("chooseThisOne");
        const submitPick = () => {
          playSfx(turn.mode === "EGG_COLORS" ? "egg_crack" : "select");
          sendRealtime({ type: "duel:pick", choiceIndex: cand.choiceIndex });
        };
        pickBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          submitPick();
        });
        card.addEventListener("click", submitPick);
        card.appendChild(pickBtn);
      }

      poolGrid.appendChild(card);
    }

    tableWrap.appendChild(poolGrid);

    if (turn.revealPending && turn.isMyTurn) {
      const nextBar = document.createElement("div");
      nextBar.className = "bd-reveal-next-bar";
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "bd-btn bd-btn-primary";
      nextBtn.textContent = t("nextPickBtn");
      nextBtn.addEventListener("click", () => {
        playSfx("select");
        sendRealtime({ type: "duel:next_turn" });
      });
      nextBar.appendChild(nextBtn);
      tableWrap.appendChild(nextBar);
    }

    host.appendChild(tableWrap);
  };

  const renderSpectatorMatchView = (host: HTMLElement, room: DuelRoomState, lang: "fr" | "en") => {
    const p1 = room.players[0];
    const p2 = room.players[1];

    const box = document.createElement("section");
    box.className = "bd-calendar-section bd-duel-room-lobby";

    const top = document.createElement("div");
    top.className = "bd-room-lobby-top";
    const info = document.createElement("div");
    info.innerHTML = `
      <div class="bd-banner-title">${p1.username} VS ${p2?.username || "?"}${
        room.settings.bo3 ? ` (${room.scores[0]}-${room.scores[1]})` : ""
      }</div>
      <div class="bd-banner-sub">${
        room.phase === "TEAM_BUILD"
          ? t("spectatingTeamBuild")
          : t("spectatingBattle", { p1: p1.username, p2: p2?.username || "?" })
      }</div>
    `;
    const rightCol = document.createElement("div");
    rightCol.className = "bd-duel-room-actions";
    const specPill = document.createElement("span");
    specPill.className = "bd-spectator-pill";
    specPill.textContent = t("spectatorBadge");
    rightCol.appendChild(specPill);

    const cdPill = mountCountdownBadge(room.turnDeadlineAt);
    if (cdPill) rightCol.appendChild(cdPill);

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
    leaveBtn.textContent = t("leaveRoomBtn");
    leaveBtn.addEventListener("click", () => {
      playSfx("select");
      sendRealtime({ type: "duel:leave" });
    });
    rightCol.appendChild(leaveBtn);

    top.appendChild(info);
    top.appendChild(rightCol);
    box.appendChild(top);

    const teamsGrid = document.createElement("div");
    teamsGrid.className = "bd-room-players-grid";
    for (const pl of [p1, p2]) {
      if (!pl) continue;
      const card = document.createElement("div");
      card.className = "bd-spec-team-card";
      const head = document.createElement("div");
      head.className = "bd-duel-player-id";
      head.appendChild(createAtlasPreviewCanvas(pl.avatarPng, pl.avatarJson, 42, true));
      const nm = document.createElement("div");
      nm.innerHTML = `
        <div class="bd-room-player-name">${pl.username}</div>
        ${
          room.phase === "TEAM_BUILD"
            ? `<div class="bd-duel-opp-status${pl.ready ? " bd-opp-is-ready" : ""}">${
                pl.ready
                  ? t("duelOppReadyBadge", { name: pl.username })
                  : t("duelOppBuildingBadge", { name: pl.username })
              }</div>`
            : ""
        }
      `;
      head.appendChild(nm);
      card.appendChild(head);

      const picksRow = document.createElement("div");
      picksRow.className = "bd-spec-picks-row";
      for (const pk of pl.picks) {
        const slot = document.createElement("div");
        slot.className = "bd-spec-pick-chip";
        slot.appendChild(
          createAtlasPreviewCanvas(pk.assets.frontAtlasPng, pk.assets.frontAtlasJson, 40, false)
        );
        const pName = document.createElement("span");
        pName.textContent = lang === "fr" ? pk.nameFr : pk.nameEn;
        slot.appendChild(pName);
        picksRow.appendChild(slot);
      }
      card.appendChild(picksRow);
      teamsGrid.appendChild(card);
    }
    box.appendChild(teamsGrid);
    host.appendChild(box);
  };

  const renderDuelTeamBuilder = (host: HTMLElement, room: DuelRoomState, lang: "fr" | "en") => {
    const team = room.myBuilderTeam!;
    const myIdx = room.mySlotIdx ?? 0;
    const me = room.players[myIdx]!;
    const opp = room.players[myIdx === 0 ? 1 : 0]!;
    const isSingles = room.settings.battleFormat !== "doubles";
    const isBss3v3 = room.settings.battleFormat === "bss3v3";

    if (!builderState || builderState.roomCode !== room.code || builderState.teamOrder.length !== team.length) {
      builderState = {
        roomCode: room.code,
        teamOrder: team.map((_, idx) => idx),
        selectedKitIds: team.map((m) => m.selectedKitId),
        activePos: 0,
        activeFilter: "ALL",
      };
    }
    const bs = builderState;

    const swapPositions = (posA: number, posB: number) => {
      if (me.ready) return;
      if (posA === posB || posA < 0 || posB < 0 || posA >= bs.teamOrder.length || posB >= bs.teamOrder.length) return;
      const next = [...bs.teamOrder];
      const tmp = next[posA];
      next[posA] = next[posB];
      next[posB] = tmp;
      bs.teamOrder = next;
      if (bs.activePos === posA) bs.activePos = posB;
      else if (bs.activePos === posB) bs.activePos = posA;
      playSfx("select");
      render();
    };

    const header = document.createElement("section");
    header.className = "bd-draft-banner bd-builder-sticky-header";

    const bo3Score = room.settings.bo3
      ? ` · ${t("bo3GameLabel", { n: room.gameNumber })} (${room.scores[0]}-${room.scores[1]})`
      : "";
    const left = document.createElement("div");
    left.innerHTML = `
      <div class="bd-banner-title">${
        isBss3v3 ? t("duelBuilderBssTitle") : isSingles ? t("kitsTitle") : t("duelBuilderTitle")
      }${bo3Score}</div>
      <div class="bd-banner-sub">${
        isSingles ? t("duelBuilderSinglesSub") : t("duelBuilderSub")
      }</div>
    `;

    const right = document.createElement("div");
    right.className = "bd-duel-ready-bar";

    const cdPill = mountCountdownBadge(room.turnDeadlineAt);
    if (cdPill) right.appendChild(cdPill);

    const oppStatus = document.createElement("span");
    oppStatus.className = `bd-duel-opp-status${opp.ready ? " bd-opp-is-ready" : ""}`;
    oppStatus.textContent = opp.ready
      ? t("duelOppReadyBadge", { name: opp.username })
      : t("duelOppBuildingBadge", { name: opp.username });
    right.appendChild(oppStatus);

    const readyBtn = document.createElement("button");
    readyBtn.type = "button";
    readyBtn.className = me.ready ? "bd-btn bd-btn-danger" : "bd-btn bd-btn-primary bd-btn-lg";
    readyBtn.textContent = me.ready ? t("duelCancelReadyBtn") : t("duelReadyBtn");
    readyBtn.addEventListener("click", () => {
      playSfx("menu_open");
      if (me.ready) {
        sendRealtime({ type: "duel:unready" });
      } else {
        const orderedKits = bs.teamOrder.map((origIdx) => bs.selectedKitIds[origIdx]);
        sendRealtime({
          type: "duel:ready",
          order: bs.teamOrder,
          kitIds: orderedKits,
        });
      }
    });
    right.appendChild(readyBtn);

    const leaveBuilderBtn = document.createElement("button");
    leaveBuilderBtn.type = "button";
    leaveBuilderBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
    leaveBuilderBtn.textContent = t("leaveRoomBtn");
    leaveBuilderBtn.addEventListener("click", () => {
      playSfx("select");
      sendRealtime({ type: "duel:leave" });
    });
    right.appendChild(leaveBuilderBtn);

    header.appendChild(left);
    header.appendChild(right);
    host.appendChild(header);

    if (me.ready) {
      const waitBanner = document.createElement("div");
      waitBanner.className = "bd-rpg-dialogue";
      waitBanner.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("duelWaitingOppReady", {
        name: opp.username,
      })}`;
      host.appendChild(waitBanner);
    }

    const dock = document.createElement("section");
    dock.className = team.length <= 3 ? "bd-team-dock" : "bd-team-dock bd-team-dock-6";
    let draggedPos: number | null = null;

    bs.teamOrder.forEach((monOrigIdx, battlePos) => {
      const mon = team[monOrigIdx];
      const activeKit =
        mon.availableKits.find((k) => k.kitId === bs.selectedKitIds[monOrigIdx]) ??
        mon.availableKits[0];
      const eff = getKitEffectiveDisplay(activeKit, mon, lang);
      const isFocused = bs.activePos === battlePos;
      const isLead = isSingles ? battlePos === 0 : battlePos < 2;

      const slotCard = document.createElement("div");
      slotCard.className = `bd-dock-slot${isFocused ? " bd-dock-focused" : ""}${
        isLead ? " bd-dock-lead" : ""
      }`;
      slotCard.draggable = !me.ready;

      slotCard.addEventListener("dragstart", (e) => {
        if (me.ready) return;
        draggedPos = battlePos;
        slotCard.classList.add("bd-dock-dragging");
        e.dataTransfer?.setData("text/plain", String(battlePos));
      });
      slotCard.addEventListener("dragend", () => {
        draggedPos = null;
        slotCard.classList.remove("bd-dock-dragging");
        dock.querySelectorAll(".bd-dock-slot").forEach((el) => el.classList.remove("bd-dock-drop"));
      });
      slotCard.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (draggedPos !== null && draggedPos !== battlePos) slotCard.classList.add("bd-dock-drop");
      });
      slotCard.addEventListener("dragleave", () => slotCard.classList.remove("bd-dock-drop"));
      slotCard.addEventListener("drop", (e) => {
        e.preventDefault();
        slotCard.classList.remove("bd-dock-drop");
        if (draggedPos !== null && draggedPos !== battlePos) swapPositions(draggedPos, battlePos);
      });

      const slotTop = document.createElement("div");
      slotTop.className = "bd-dock-top";
      const posTag = document.createElement("span");
      posTag.className = `bd-dock-pos${isLead ? " bd-dock-pos-lead" : ""}`;
      posTag.textContent = isSingles
        ? battlePos === 0
          ? t("makeLead")
          : `#${battlePos + 1}`
        : battlePos === 0
          ? t("posLead1")
          : battlePos === 1
            ? t("posLead2")
            : `#${battlePos + 1}`;
      slotTop.appendChild(posTag);

      if (!me.ready) {
        const arrows = document.createElement("div");
        arrows.className = "bd-dock-arrows";
        if (battlePos > 0) {
          const lb = document.createElement("button");
          lb.type = "button";
          lb.className = "bd-mini-order-btn";
          lb.textContent = "<";
          lb.addEventListener("click", (ev) => {
            ev.stopPropagation();
            swapPositions(battlePos, battlePos - 1);
          });
          arrows.appendChild(lb);
        }
        if (battlePos < bs.teamOrder.length - 1) {
          const rb = document.createElement("button");
          rb.type = "button";
          rb.className = "bd-mini-order-btn";
          rb.textContent = ">";
          rb.addEventListener("click", (ev) => {
            ev.stopPropagation();
            swapPositions(battlePos, battlePos + 1);
          });
          arrows.appendChild(rb);
        }
        slotTop.appendChild(arrows);
      }
      slotCard.appendChild(slotTop);

      const slotBody = document.createElement("div");
      slotBody.className = "bd-dock-body";
      slotBody.appendChild(createAtlasPreviewCanvas(eff.png, eff.json, 48, isFocused));
      const slotInfo = document.createElement("div");
      slotInfo.className = "bd-dock-info";
      const kitLabel = lang === "fr" ? activeKit.labelFr : activeKit.labelEn;
      slotInfo.innerHTML = `
        <div class="bd-dock-name">${eff.name}</div>
        <div class="bd-dock-kit">${kitLabel}</div>
      `;
      slotBody.appendChild(slotInfo);
      slotCard.appendChild(slotBody);

      slotCard.addEventListener("click", () => {
        if (bs.activePos === battlePos) return;
        playSfx("select");
        bs.activePos = battlePos;
        bs.activeFilter = "ALL";
        render();
      });
      dock.appendChild(slotCard);
    });
    host.appendChild(dock);

    const focusedOrigIdx = bs.teamOrder[bs.activePos];
    const focusedMon = team[focusedOrigIdx];
    const focusedKit =
      focusedMon.availableKits.find((k) => k.kitId === bs.selectedKitIds[focusedOrigIdx]) ??
      focusedMon.availableKits[0];
    const focusedEff = getKitEffectiveDisplay(focusedKit, focusedMon, lang);

    const workspace = document.createElement("section");
    workspace.className = "bd-builder-workspace";

    const inspector = document.createElement("aside");
    inspector.className = "bd-inspector-card";

    const inspHero = document.createElement("div");
    inspHero.className = "bd-inspector-hero";
    inspHero.appendChild(createAtlasPreviewCanvas(focusedEff.png, focusedEff.json, 102, true));
    const bst =
      focusedEff.stats.hp +
      focusedEff.stats.atk +
      focusedEff.stats.def +
      focusedEff.stats.spa +
      focusedEff.stats.spd +
      focusedEff.stats.spe;
    const inspHead = document.createElement("div");
    inspHead.className = "bd-inspector-head";
    inspHead.innerHTML = `
      <div class="bd-inspector-name">${focusedEff.name}</div>
      <div class="bd-type-pills" style="justify-content:flex-start;">
        ${focusedEff.types
          .map(
            (tp) =>
              `<span class="bd-type-pill" style="background:${TYPE_COLORS[tp] ?? "#555"}">${translateType(tp)}</span>`
          )
          .join("")}
      </div>
      <div class="bd-inspector-bst">BST ${bst}</div>
    `;
    inspHero.appendChild(inspHead);
    inspector.appendChild(inspHero);

    const specBox = document.createElement("div");
    specBox.className = "bd-inspector-specs";
    const focusedTera = focusedKit.teraType ?? focusedEff.types[0] ?? focusedMon.types[0];
    const makeRow = (label: string, val: string, desc?: string) => {
      const row = document.createElement("div");
      row.className = desc ? "bd-spec-row bd-spec-hoverable" : "bd-spec-row";
      row.innerHTML = `<span>${label}</span><strong class="${desc ? "bd-spec-value-hint" : ""}">${val}</strong>`;
      if (desc) {
        const tip = document.createElement("div");
        tip.className = "bd-spec-tooltip";
        tip.innerHTML = `<div class="bd-spec-tt-title">${val}</div><div class="bd-spec-tt-desc">${desc}</div>`;
        row.appendChild(tip);
      }
      return row;
    };
    specBox.appendChild(makeRow(t("itemLabel"), translateItem(focusedKit.item), getItemDesc(focusedKit.item)));
    specBox.appendChild(makeRow(t("abilityLabel"), translateAbility(focusedEff.ability), getAbilityDesc(focusedEff.ability)));
    const teraRow = document.createElement("div");
    teraRow.className = "bd-spec-row";
    teraRow.innerHTML = `<span>${t("teraLabel")}</span><strong><span class="bd-gimmick-pill" style="background:${TYPE_COLORS[focusedTera] ?? "#555"}">${translateType(focusedTera)}</span></strong>`;
    specBox.appendChild(teraRow);
    specBox.appendChild(makeRow(t("evsLabel"), formatEvsSpread(focusedKit.evs)));
    inspector.appendChild(specBox);

    const movesBox = document.createElement("div");
    movesBox.className = "bd-inspector-moves";
    for (const moveEn of focusedKit.moves) {
      const meta = getMoveMeta(moveEn);
      const wrap = document.createElement("div");
      wrap.className = "bd-move-wrap";
      const pill = document.createElement("div");
      pill.className = "bd-insp-move-pill";
      pill.style.setProperty("--bd-move-col", meta.typeColor);
      pill.innerHTML = `
        <span class="bd-insp-move-name">${meta.name}</span>
        ${renderMoveCategoryIconHtml(meta.category, meta.categoryLabel, "sm")}
      `;
      const powerStr = meta.basePower > 0 ? String(meta.basePower) : "—";
      const accStr = meta.accuracy === true ? "—" : `${meta.accuracy}%`;
      const tt = document.createElement("div");
      tt.className = "bd-move-tooltip";
      tt.innerHTML = `
        <div class="bd-tt-header">
          <span class="bd-tt-type" style="background:${meta.typeColor}">${meta.typeLabel}</span>
          <span class="bd-tt-cat-wrap">${renderMoveCategoryIconHtml(meta.category, meta.categoryLabel, "sm")}<span>${meta.categoryLabel}</span></span>
        </div>
        <div class="bd-tt-stats"><span>${t("powerLabel")} ${powerStr}</span><span>${t("accuracyLabel")} ${accStr}</span></div>
        ${meta.desc ? `<div class="bd-tt-desc">${meta.desc}</div>` : ""}
      `;
      wrap.appendChild(pill);
      wrap.appendChild(tt);
      movesBox.appendChild(wrap);
    }
    inspector.appendChild(movesBox);

    const statsBox = document.createElement("div");
    statsBox.className = "bd-stats-bars";
    const statEntries: [string, number][] = [
      [t("hpUnit"), focusedEff.stats.hp],
      [translateStat("atk"), focusedEff.stats.atk],
      [translateStat("def"), focusedEff.stats.def],
      [translateStat("spa"), focusedEff.stats.spa],
      [translateStat("spd"), focusedEff.stats.spd],
      [translateStat("spe"), focusedEff.stats.spe],
    ];
    for (const [label, val] of statEntries) {
      const pct = Math.min(100, Math.round((val / 180) * 100));
      const row = document.createElement("div");
      row.className = "bd-stat-bar-row";
      row.innerHTML = `
        <span class="bd-stat-bar-lbl">${label}</span>
        <span class="bd-stat-bar-val">${val}</span>
        <div class="bd-stat-bar-track"><div class="bd-stat-bar-fill" style="width:${pct}%;background:${statBarColor(val)}"></div></div>
      `;
      statsBox.appendChild(row);
    }
    inspector.appendChild(statsBox);
    workspace.appendChild(inspector);

    const browser = document.createElement("div");
    browser.className = "bd-kit-browser";
    const speciesMap = new Map<number, { id: number; name: string; png: string; json: string; count: number }>();
    let megaCount = 0;
    for (const k of focusedMon.availableKits) {
      if (k.role === "MEGA" || Boolean(k.megaForme)) megaCount++;
      const ex = speciesMap.get(k.sourcePokemonId);
      if (ex) ex.count++;
      else {
        speciesMap.set(k.sourcePokemonId, {
          id: k.sourcePokemonId,
          name: lang === "fr" ? k.sourceNameFr : k.sourceNameEn,
          png: k.sourceAssets.frontAtlasPng,
          json: k.sourceAssets.frontAtlasJson,
          count: 1,
        });
      }
    }

    const tabsBar = document.createElement("div");
    tabsBar.className = "bd-form-tabs";
    const makeTab = (key: string, label: string, count: number, sprite?: { png: string; json: string }, extra = "") => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `bd-form-tab${bs.activeFilter === key ? " bd-form-tab-active" : ""} ${extra}`;
      if (sprite) btn.appendChild(createAtlasPreviewCanvas(sprite.png, sprite.json, 22, false));
      const sp = document.createElement("span");
      sp.textContent = `${label} (${count})`;
      btn.appendChild(sp);
      btn.addEventListener("click", () => {
        playSfx("select");
        bs.activeFilter = key;
        render();
      });
      return btn;
    };
    tabsBar.appendChild(makeTab("ALL", t("allFilter"), focusedMon.availableKits.length));
    if (speciesMap.size > 1 || megaCount > 0) {
      for (const sp of speciesMap.values()) {
        tabsBar.appendChild(makeTab(`SP:${sp.id}`, sp.name, sp.count, { png: sp.png, json: sp.json }));
      }
      if (megaCount > 0) tabsBar.appendChild(makeTab("MEGA", t("megaFilter"), megaCount, undefined, "bd-tab-mega"));
    }
    browser.appendChild(tabsBar);

    const filteredKits = focusedMon.availableKits.filter((k) => {
      if (bs.activeFilter === "ALL") return true;
      if (bs.activeFilter === "MEGA") return k.role === "MEGA" || Boolean(k.megaForme);
      if (bs.activeFilter.startsWith("SP:")) return k.sourcePokemonId === Number(bs.activeFilter.slice(3));
      return true;
    });

    const kitGrid = document.createElement("div");
    kitGrid.className = "bd-builder-kits-grid";
    for (const kit of filteredKits) {
      const isSelected = bs.selectedKitIds[focusedOrigIdx] === kit.kitId;
      const isMega = kit.role === "MEGA" || Boolean(kit.megaForme);
      const eff = getKitEffectiveDisplay(kit, focusedMon, lang);
      const kitLabel = lang === "fr" ? kit.labelFr : kit.labelEn;

      const card = document.createElement("button");
      card.type = "button";
      card.disabled = me.ready;
      card.className = `bd-kit-card${isSelected ? " bd-kit-selected" : ""}${
        kit.isEvolutionKit ? " bd-kit-evo" : ""
      }${isMega ? " bd-kit-mega" : ""}`;

      const topRow = document.createElement("div");
      topRow.className = "bd-kit-card-top";
      if (isMega || eff.isAlt || kit.isEvolutionKit) {
        topRow.appendChild(createAtlasPreviewCanvas(eff.png, eff.json, 36, false));
      }
      const headCol = document.createElement("div");
      headCol.style.flex = "1";
      headCol.style.minWidth = "0";
      const cardTera = kit.teraType ?? eff.types[0] ?? focusedMon.types[0];
      headCol.innerHTML = `
        <div class="bd-kit-head-line">
          <span class="bd-kit-title">${kitLabel}</span>
          ${kit.sourceTag ? `<span class="bd-kit-source-tag">${kit.sourceTag}</span>` : ""}
        </div>
        <div class="bd-kit-sub-line">
          <span class="bd-kit-source-badge ${isMega ? "bd-badge-mega" : eff.isAlt ? "bd-badge-alt" : kit.isEvolutionKit ? "bd-badge-evo" : ""}">${eff.name}</span>
          ${eff.isAlt ? `<span class="bd-gimmick-pill bd-badge-alt">${t("ashFormBadge")}</span>` : ""}
          <span class="bd-gimmick-pill" style="background:${TYPE_COLORS[cardTera] ?? "#555"}">${t("teraLabel")} ${translateType(cardTera)}</span>
        </div>
      `;
      topRow.appendChild(headCol);
      card.appendChild(topRow);

      const metaLine = document.createElement("div");
      metaLine.className = "bd-kit-inline-meta";
      metaLine.textContent = `${translateItem(kit.item)} · ${translateAbility(eff.ability)}`;
      card.appendChild(metaLine);

      const movesWrap = document.createElement("div");
      movesWrap.className = "bd-moves-list";
      for (const m of kit.moves) {
        const mMeta = getMoveMeta(m);
        const tag = document.createElement("span");
        tag.className = "bd-move-tag";
        tag.style.borderLeft = `3px solid ${mMeta.typeColor}`;
        tag.textContent = mMeta.name;
        movesWrap.appendChild(tag);
      }
      card.appendChild(movesWrap);

      card.addEventListener("click", () => {
        if (me.ready) return;
        playSfx("select");
        bs.selectedKitIds[focusedOrigIdx] = kit.kitId;
        render();
      });
      kitGrid.appendChild(card);
    }

    browser.appendChild(kitGrid);
    workspace.appendChild(browser);
    host.appendChild(workspace);
  };

  const renderFinishedRoom = (host: HTMLElement, room: DuelRoomState) => {
    const winner =
      room.matchWinnerSlot !== null ? room.players[room.matchWinnerSlot] : room.players[0];
    const p1 = room.players[0];
    const p2 = room.players[1];

    const box = document.createElement("section");
    box.className = "bd-calendar-section bd-duel-waiting";
    box.innerHTML = `
      <h2 class="bd-banner-title">${t("duelMatchWon", { name: winner?.username || "?" })}</h2>
      <div class="bd-duel-code-block">
        <span class="bd-duel-code-lbl">${p1.username} VS ${p2?.username || "?"}</span>
        <span class="bd-duel-code-val">${room.scores[0]} - ${room.scores[1]}</span>
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "bd-duel-waiting-actions";

    if (room.myRole === "player") {
      const rematchBtn = document.createElement("button");
      rematchBtn.type = "button";
      rematchBtn.className = "bd-btn bd-btn-primary bd-btn-lg";
      rematchBtn.textContent = t("rematchBtn");
      rematchBtn.addEventListener("click", () => {
        playSfx("select");
        builderState = null;
        sendRealtime({ type: "duel:rematch" });
      });
      actions.appendChild(rematchBtn);
    }

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "bd-btn bd-btn-danger";
    leaveBtn.textContent = t("leaveRoomBtn");
    leaveBtn.addEventListener("click", () => {
      playSfx("select");
      sendRealtime({ type: "duel:leave" });
    });

    actions.appendChild(leaveBtn);
    box.appendChild(actions);
    host.appendChild(box);
  };

  const unsubscribe = onDuelEvent((ev: RealtimeDuelEvent) => {
    if (ev.type === "duel:lobby_list") {
      rooms = ev.rooms;
      if (!activeRoom) render();
    } else if (ev.type === "duel:state") {
      activeRoom = ev.room;
      errorMsg = "";
      render();
    } else if (ev.type === "duel:left") {
      activeRoom = null;
      builderState = null;
      render();
    } else if (ev.type === "duel:closed") {
      activeRoom = null;
      builderState = null;
      errorMsg = ev.reason;
      render();
    } else if (ev.type === "duel:error") {
      errorMsg = ev.error;
      render();
    } else if (ev.type === "duel:battle_start") {
      stopAudio();
      stopCountdown();
      onStartDuelBattle(ev.reveal);
    }
  });

  sendRealtime({ type: "duel:list" });
  render();

  return () => {
    stopAudio();
    stopCountdown();
    unsubscribe();
  };
}
