import type {
  DraftRevealResponse,
  MaskedChallengeResponse,
  RevealedPokemon,
  RoundRevealResponse,
  SelectableKit,
} from "../types";
import { apiAssetUrl, revealRound, submitDraft } from "../api-client";
import { saveDraftRun } from "../storage";
import {
  formatShortDate,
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
import { createColoredEggCanvas } from "./egg-renderer";
import { createAbilitiesClueEl, createMovesetClueEl } from "./clue-renderer";
import { createAtlasPreviewCanvas } from "./sprite-preview";
import { createPokeballIcon } from "./pokeball-icon";
import { renderMoveCategoryIconHtml } from "./type-badges";
import { duckBgm, playCryAudio, playSfx } from "../audio-manager";

function createPokemonMysterySilhouette(): HTMLElement {
  const box = document.createElement("div");
  box.className = "bd-silhouette-box bd-who-is-that-box";

  const img = document.createElement("img");
  img.src = "./images/pokemon/sub.png";
  img.alt = "Pokemon";
  img.width = 76;
  img.height = 76;
  img.className = "bd-pixel-img bd-sub-silhouette";
  box.appendChild(img);

  return box;
}

function createPixelSpeakerSvg(): string {
  return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="image-rendering:pixelated;vertical-align:middle;">
    <path d="M2 6h3l4-3v10l-4-3H2V6z" fill="currentColor"/>
    <path d="M11 5h1v6h-1V5zm2-2h1v10h-1V3z" fill="currentColor"/>
  </svg>`;
}

export interface DraftScreenState {
  roundIndex: number;
  selectedSlots: number[];
  roundReveals: (RoundRevealResponse | undefined)[];
  draftCompleted: boolean;
  reveal: DraftRevealResponse | null;
  selectedKitIds: string[];
  teamOrder: number[];
  activeBuilderPos?: number;
  activeKitFilter?: string;
}

function persistDraftState(date: string, state: DraftScreenState): void {
  saveDraftRun({
    date,
    roundIndex: state.roundIndex,
    selectedSlots: [...state.selectedSlots],
    roundReveals: state.roundReveals.map((r) => r ?? null),
    draftCompleted: state.draftCompleted,
    selectedKitIds: [...state.selectedKitIds],
    teamOrder: [...state.teamOrder],
  });
}

export function renderDraftScreen(
  container: HTMLElement,
  challenge: MaskedChallengeResponse,
  state: DraftScreenState,
  onBack: () => void,
  onLaunchBattle: (reveal: DraftRevealResponse) => void
): () => void {
  let currentAudio: HTMLAudioElement | null = null;
  let activeAudioBtn: HTMLButtonElement | null = null;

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

  const renderCurrentStep = () => {
    stopAudio();
    container.innerHTML = "";

    if (state.reveal) {
      renderTeamBuilderScreen(
        container,
        state.reveal,
        state,
        onBack,
        onLaunchBattle,
        () => renderCurrentStep()
      );
      return;
    }

    const lang = getLang();
    const totalRounds = challenge.rounds.length;
    const roundIdx = Math.min(state.roundIndex, totalRounds - 1);
    const candidates = challenge.rounds[roundIdx] ?? [];
    const revealedThisRound = state.roundReveals[roundIdx];

    const banner = document.createElement("section");
    banner.className = "bd-draft-banner";

    const leftGroup = document.createElement("div");
    leftGroup.style.display = "flex";
    leftGroup.style.alignItems = "center";
    leftGroup.style.gap = "12px";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "bd-btn";
    backBtn.textContent = t("backCalendar");
    backBtn.addEventListener("click", () => {
      playSfx("select");
      stopAudio();
      onBack();
    });

    const titleWrap = document.createElement("div");
    titleWrap.innerHTML = `
      <div class="bd-banner-title">
        ${formatShortDate(challenge.date)} · ${t("roundLabel", { cur: roundIdx + 1, total: totalRounds })}
      </div>
    `;
    leftGroup.appendChild(backBtn);
    leftGroup.appendChild(titleWrap);

    const tray = document.createElement("div");
    tray.className = "bd-starter-tray";
    for (let r = 0; r < totalRounds; r++) {
      const slotEl = document.createElement("div");
      slotEl.className = `bd-tray-slot${r === roundIdx ? " bd-tray-current" : ""}`;
      const rev = state.roundReveals[r];
      const chosenMon = rev?.candidates.find((c) => c.chosen);
      if (chosenMon) {
        slotEl.appendChild(
          createAtlasPreviewCanvas(
            chosenMon.assets.frontAtlasPng,
            chosenMon.assets.frontAtlasJson,
            34,
            false
          )
        );
      } else {
        slotEl.appendChild(createPokeballIcon(r < roundIdx ? "POKE_BALL" : "EMPTY", 24));
      }
      tray.appendChild(slotEl);
    }

    banner.appendChild(leftGroup);
    banner.appendChild(tray);
    container.appendChild(banner);

    const dialogueBox = document.createElement("section");
    dialogueBox.className = "bd-rpg-dialogue";
    if (revealedThisRound) {
      const picked = revealedThisRound.candidates.find((c) => c.chosen);
      const pickedName = picked ? (lang === "fr" ? picked.nameFr : picked.nameEn) : "";
      dialogueBox.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("starterRevealPrompt", { name: pickedName })}`;
    } else {
      dialogueBox.innerHTML = `<span class="bd-rpg-arrow">&gt;</span> ${t("starterPrompt")}`;
    }
    container.appendChild(dialogueBox);

    const tableWrap = document.createElement("section");
    tableWrap.className = "bd-starter-table";

    const poolGrid = document.createElement("div");
    poolGrid.className = "bd-pool-grid bd-pool-grid-3";

    if (revealedThisRound) {
      for (const item of revealedThisRound.candidates) {
        const card = document.createElement("div");
        card.className = `bd-starter-pedestal bd-reveal-pop ${
          item.chosen ? "bd-pedestal-chosen" : "bd-pedestal-missed"
        }`;

        const badge = document.createElement("div");
        badge.className = `bd-reveal-badge ${item.chosen ? "bd-badge-chosen" : "bd-badge-missed"}`;
        badge.textContent = item.chosen ? t("chosenBadge") : t("missedBadge");
        card.appendChild(badge);

        const spriteFrame = document.createElement("div");
        spriteFrame.className = "bd-pedestal-stage";
        spriteFrame.appendChild(
          createAtlasPreviewCanvas(
            item.assets.frontAtlasPng,
            item.assets.frontAtlasJson,
            104,
            item.chosen
          )
        );
        card.appendChild(spriteFrame);

        const nameEl = document.createElement("div");
        nameEl.className = "bd-starter-name";
        nameEl.textContent = lang === "fr" ? item.nameFr : item.nameEn;
        card.appendChild(nameEl);

        const types = document.createElement("div");
        types.className = "bd-type-pills";
        for (const tp of item.types) {
          const pill = document.createElement("span");
          pill.className = "bd-type-pill";
          pill.style.backgroundColor = TYPE_COLORS[tp] ?? "#555";
          pill.textContent = translateType(tp);
          types.appendChild(pill);
        }
        card.appendChild(types);

        poolGrid.appendChild(card);
      }

      tableWrap.appendChild(poolGrid);

      const nextBar = document.createElement("div");
      nextBar.className = "bd-reveal-next-bar";

      const isLastRound = roundIdx + 1 >= totalRounds;
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "bd-btn bd-btn-primary bd-btn-lg";
      nextBtn.textContent = isLastRound ? t("goToKitsBtn") : t("nextPickBtn");

      nextBtn.addEventListener("click", async () => {
        playSfx("select");
        if (!isLastRound) {
          state.roundIndex = roundIdx + 1;
          persistDraftState(challenge.date, state);
          renderCurrentStep();
          return;
        }
        nextBtn.disabled = true;
        nextBtn.textContent = t("launchingBattle");
        try {
          const reveal = await submitDraft(challenge.date, state.selectedSlots);
          state.draftCompleted = true;
          state.reveal = reveal;
          state.selectedKitIds = reveal.playerTeam.map((m) => m.selectedKitId);
          state.teamOrder = reveal.playerTeam.map((_, idx) => idx);
          state.activeBuilderPos = 0;
          state.activeKitFilter = "ALL";
          persistDraftState(challenge.date, state);
          renderCurrentStep();
        } catch (err) {
          nextBtn.disabled = false;
          nextBtn.textContent = t("goToKitsBtn");
          const errDiv = document.createElement("div");
          errDiv.className = "bd-error-box";
          errDiv.textContent = (err as Error).message;
          container.prepend(errDiv);
        }
      });

      nextBar.appendChild(nextBtn);
      tableWrap.appendChild(nextBar);
    } else {
      let locking = false;

      const pickCandidate = async (slotIndex: number, cardEl: HTMLElement) => {
        if (locking) return;
        locking = true;
        stopAudio();

        cardEl.classList.add("bd-pedestal-opening");
        playSfx(challenge.mode === "EGG_COLORS" ? "egg_crack" : "select");
        try {
          const [roundRev] = await Promise.all([
            revealRound(challenge.date, roundIdx, slotIndex),
            new Promise((r) => setTimeout(r, 340)),
          ]);
          state.selectedSlots[roundIdx] = slotIndex;
          state.roundReveals[roundIdx] = roundRev;
          if (roundIdx + 1 >= totalRounds) {
            state.draftCompleted = true;
          }
          persistDraftState(challenge.date, state);

          if (challenge.mode === "EGG_COLORS") {
            playSfx("egg_hatch");
          }
          const chosen = roundRev.candidates.find((c) => c.chosen);
          if (chosen) {
            playCryAudio(`.${chosen.assets.cry}`, 0.35);
          }
          renderCurrentStep();
        } catch (err) {
          locking = false;
          cardEl.classList.remove("bd-pedestal-opening");
          const errDiv = document.createElement("div");
          errDiv.className = "bd-error-box";
          errDiv.textContent = (err as Error).message;
          container.prepend(errDiv);
        }
      };

      candidates.forEach((candidate, cIdx) => {
        const card = document.createElement("div");
        card.className = "bd-starter-pedestal bd-pedestal-selectable";
        card.setAttribute("role", "button");
        card.tabIndex = 0;

        const topHead = document.createElement("div");
        topHead.className = "bd-pedestal-head";
        topHead.appendChild(createPokeballIcon("POKE_BALL", 20));
        const numSpan = document.createElement("span");
        numSpan.textContent = `No.${cIdx + 1}`;
        topHead.appendChild(numSpan);
        card.appendChild(topHead);

        const visualWrap = document.createElement("div");
        visualWrap.className = "bd-pedestal-visual";

        if (challenge.mode === "EGG_COLORS" && candidate.dominantColors) {
          visualWrap.appendChild(createColoredEggCanvas(candidate.dominantColors, 4));
          card.appendChild(visualWrap);

          const swatches = document.createElement("div");
          swatches.className = "bd-color-swatches";
          for (const hex of candidate.dominantColors) {
            const sw = document.createElement("span");
            sw.className = "bd-swatch";
            sw.style.backgroundColor = hex;
            swatches.appendChild(sw);
          }
          card.appendChild(swatches);
        } else if (challenge.mode === "POKEDEX_DESC") {
          visualWrap.appendChild(createPokemonMysterySilhouette());
          card.appendChild(visualWrap);

          const desc = lang === "en" ? candidate.descriptionEn : candidate.descriptionFr;
          if (desc) {
            const quote = document.createElement("div");
            quote.className = "bd-pokedex-quote";
            quote.innerHTML = `
              <span class="bd-pokedex-version">${desc.version}</span>
              <span>"${desc.text}"</span>
            `;
            card.appendChild(quote);
          }
        } else if (challenge.mode === "MOVESET") {
          visualWrap.appendChild(createPokemonMysterySilhouette());
          card.appendChild(visualWrap);

          if (candidate.moves && candidate.moves.length > 0) {
            card.appendChild(createMovesetClueEl(candidate.moves));
          }
        } else if (challenge.mode === "ABILITY") {
          visualWrap.appendChild(createPokemonMysterySilhouette());
          card.appendChild(visualWrap);

          if (candidate.abilities && candidate.abilities.length > 0) {
            card.appendChild(createAbilitiesClueEl(candidate.abilities));
          }
        } else if (challenge.mode === "CRY") {
          visualWrap.appendChild(createPokemonMysterySilhouette());
          card.appendChild(visualWrap);

          if (candidate.cryUrl) {
            const playBtn = document.createElement("button");
            playBtn.type = "button";
            playBtn.className = "bd-cry-btn";
            playBtn.innerHTML = `${createPixelSpeakerSvg()} <span>${t("playCry")}</span>`;
            playBtn.addEventListener("click", (ev) => {
              ev.stopPropagation();
              const wasSame = activeAudioBtn === playBtn;
              stopAudio();
              if (wasSame) return;

              const audio = new Audio(apiAssetUrl(candidate.cryUrl!));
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
            card.appendChild(playBtn);
          }
        }

        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = "bd-btn bd-btn-primary";
        pickBtn.style.marginTop = "auto";
        pickBtn.style.width = "100%";
        pickBtn.textContent = t("chooseThisOne");
        pickBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          void pickCandidate(candidate.slotIndex, card);
        });
        card.appendChild(pickBtn);

        card.addEventListener("click", () => {
          void pickCandidate(candidate.slotIndex, card);
        });
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void pickCandidate(candidate.slotIndex, card);
          }
        });

        poolGrid.appendChild(card);
      });

      tableWrap.appendChild(poolGrid);
    }

    container.appendChild(tableWrap);
  };

  renderCurrentStep();
  return stopAudio;
}

function getKitEffectiveDisplay(kit: SelectableKit, mon: RevealedPokemon, lang: "fr" | "en") {
  const isMega = Boolean(kit.megaAssets) && (kit.role === "MEGA" || Boolean(kit.megaForme));
  const isAlt = !isMega && Boolean(kit.altAssets);
  const baseName = lang === "fr" ? kit.sourceNameFr : kit.sourceNameEn;
  const suffix = kit.megaForme?.endsWith("-X")
    ? " X"
    : kit.megaForme?.endsWith("-Y")
      ? " Y"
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

function statBarColor(val: number): string {
  if (val >= 115) return "#38bdf8";
  if (val >= 90) return "#2ec46a";
  if (val >= 65) return "#f0b92b";
  return "#e65b46";
}

/**
 * High-UX Team Order & Showdown Kit Builder:
 * - Top 3-Slot Interactive Team Dock (Drag & Drop + 1-click Lead / < > arrows + click slot to edit)
 * - Left Sticky Live Build Inspector (animated sprite, Base Stat bars, Item/Ability/Nature/EVs, 4 type-colored moves with tooltips)
 * - Right Filterable Kit Browser (Species / Evolution / Mega / Role tabs + scannable 2-col cards)
 */
function renderTeamBuilderScreen(
  container: HTMLElement,
  reveal: DraftRevealResponse,
  state: DraftScreenState,
  onBack: () => void,
  onLaunchBattle: (reveal: DraftRevealResponse) => void,
  onRerender: () => void
): void {
  container.innerHTML = "";
  const lang = getLang();

  if (state.teamOrder.length !== reveal.playerTeam.length) {
    state.teamOrder = reveal.playerTeam.map((_, i) => i);
  }
  for (let i = 0; i < reveal.playerTeam.length; i++) {
    if (!state.selectedKitIds[i]) {
      state.selectedKitIds[i] = reveal.playerTeam[i].selectedKitId;
    }
  }
  if (
    state.activeBuilderPos === undefined ||
    state.activeBuilderPos < 0 ||
    state.activeBuilderPos >= state.teamOrder.length
  ) {
    state.activeBuilderPos = 0;
  }

  const swapPositions = (posA: number, posB: number) => {
    if (posA === posB || posA < 0 || posB < 0 || posA >= state.teamOrder.length || posB >= state.teamOrder.length) {
      return;
    }
    const order = [...state.teamOrder];
    const tmp = order[posA];
    order[posA] = order[posB];
    order[posB] = tmp;
    state.teamOrder = order;
    if (state.activeBuilderPos === posA) state.activeBuilderPos = posB;
    else if (state.activeBuilderPos === posB) state.activeBuilderPos = posA;
    playSfx("select");
    persistDraftState(reveal.date, state);
    onRerender();
  };

  const launchNow = async (btns: HTMLButtonElement[]) => {
    playSfx("menu_open");
    for (const b of btns) {
      b.disabled = true;
      b.textContent = t("launchingBattle");
    }
    try {
      const orderedSlots = state.teamOrder.map((origIdx) => reveal.selectedSlots[origIdx]);
      const orderedKits = state.teamOrder.map((origIdx) => state.selectedKitIds[origIdx]);
      const finalReveal = await submitDraft(reveal.date, orderedSlots, orderedKits);
      onLaunchBattle(finalReveal);
    } catch (err) {
      for (const b of btns) {
        b.disabled = false;
        b.textContent = t("launchBattle");
      }
      const errDiv = document.createElement("div");
      errDiv.className = "bd-error-box";
      errDiv.textContent = (err as Error).message;
      container.prepend(errDiv);
    }
  };

  // Top Sticky Header Bar (stays docked at top while scrolling through kits)
  const header = document.createElement("section");
  header.className = "bd-draft-banner bd-builder-sticky-header";

  const headLeft = document.createElement("div");
  headLeft.style.display = "flex";
  headLeft.style.alignItems = "center";
  headLeft.style.gap = "12px";

  const backTopBtn = document.createElement("button");
  backTopBtn.type = "button";
  backTopBtn.className = "bd-btn";
  backTopBtn.textContent = t("backCalendar");
  backTopBtn.addEventListener("click", () => {
    playSfx("select");
    onBack();
  });

  const titleBox = document.createElement("div");
  titleBox.innerHTML = `
    <div class="bd-banner-title">${t("kitsTitle")}</div>
    <div class="bd-banner-sub">${t("kitsSub")}</div>
  `;
  headLeft.appendChild(backTopBtn);
  headLeft.appendChild(titleBox);

  const launchBtnTop = document.createElement("button");
  launchBtnTop.type = "button";
  launchBtnTop.className = "bd-btn bd-btn-primary bd-btn-lg";
  launchBtnTop.textContent = t("launchBattle");
  launchBtnTop.addEventListener("click", () => void launchNow([launchBtnTop]));

  header.appendChild(headLeft);
  header.appendChild(launchBtnTop);
  container.appendChild(header);

  // =========================================================================
  // 1. TOP 3-SLOT INTERACTIVE TEAM DOCK (Drag & Drop + Reorder + Active Tab)
  // =========================================================================
  const dock = document.createElement("section");
  dock.className = "bd-team-dock";

  const posLabels = [t("posLead"), t("posSecond"), t("posThird")];
  let draggedPos: number | null = null;

  state.teamOrder.forEach((monOrigIdx, battlePos) => {
    const mon = reveal.playerTeam[monOrigIdx];
    const activeKit =
      mon.availableKits.find((k) => k.kitId === state.selectedKitIds[monOrigIdx]) ??
      mon.availableKits[0];
    const eff = getKitEffectiveDisplay(activeKit, mon, lang);
    const isFocused = state.activeBuilderPos === battlePos;

    const slotCard = document.createElement("div");
    slotCard.className = `bd-dock-slot${isFocused ? " bd-dock-focused" : ""}${
      battlePos === 0 ? " bd-dock-lead" : ""
    }`;
    slotCard.draggable = true;
    slotCard.setAttribute("role", "button");
    slotCard.tabIndex = 0;

    slotCard.addEventListener("dragstart", (e) => {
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
      if (draggedPos !== null && draggedPos !== battlePos) {
        slotCard.classList.add("bd-dock-drop");
      }
    });
    slotCard.addEventListener("dragleave", () => {
      slotCard.classList.remove("bd-dock-drop");
    });
    slotCard.addEventListener("drop", (e) => {
      e.preventDefault();
      slotCard.classList.remove("bd-dock-drop");
      if (draggedPos !== null && draggedPos !== battlePos) {
        swapPositions(draggedPos, battlePos);
      }
    });

    // Top bar inside dock slot: Position tag + Reorder arrows / Make Lead
    const slotTop = document.createElement("div");
    slotTop.className = "bd-dock-top";

    const posTag = document.createElement("span");
    posTag.className = `bd-dock-pos${battlePos === 0 ? " bd-dock-pos-lead" : ""}`;
    posTag.textContent = posLabels[battlePos];
    slotTop.appendChild(posTag);

    const arrows = document.createElement("div");
    arrows.className = "bd-dock-arrows";

    if (battlePos > 0) {
      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.className = "bd-mini-order-btn";
      leftBtn.textContent = "<";
      leftBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        swapPositions(battlePos, battlePos - 1);
      });
      arrows.appendChild(leftBtn);
    }
    if (battlePos < state.teamOrder.length - 1) {
      const rightBtn = document.createElement("button");
      rightBtn.type = "button";
      rightBtn.className = "bd-mini-order-btn";
      rightBtn.textContent = ">";
      rightBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        swapPositions(battlePos, battlePos + 1);
      });
      arrows.appendChild(rightBtn);
    }
    slotTop.appendChild(arrows);
    slotCard.appendChild(slotTop);

    // Body: Animated sprite + Name + Active kit pill + Tera badge
    const slotBody = document.createElement("div");
    slotBody.className = "bd-dock-body";
    slotBody.appendChild(createAtlasPreviewCanvas(eff.png, eff.json, 56, isFocused));

    const slotInfo = document.createElement("div");
    slotInfo.className = "bd-dock-info";
    const kitLabel = lang === "fr" ? activeKit.labelFr : activeKit.labelEn;
    const dockTera = activeKit.teraType ?? eff.types[0] ?? mon.types[0];
    const gimmickHtml = dockTera
      ? `<span class="bd-gimmick-pill" style="background:${TYPE_COLORS[dockTera] ?? "#555"}">${t("teraLabel")} ${translateType(dockTera)}</span>`
      : "";
    slotInfo.innerHTML = `
      <div class="bd-dock-name">${eff.name}</div>
      <div class="bd-dock-kit">${kitLabel} · ${translateItem(activeKit.item)}</div>
      <div class="bd-dock-tags">${gimmickHtml}</div>
    `;
    slotBody.appendChild(slotInfo);
    slotCard.appendChild(slotBody);

    const selectSlot = () => {
      if (state.activeBuilderPos === battlePos) return;
      playSfx("select");
      state.activeBuilderPos = battlePos;
      state.activeKitFilter = "ALL";
      onRerender();
    };
    slotCard.addEventListener("click", selectSlot);
    slotCard.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectSlot();
      }
    });

    dock.appendChild(slotCard);
  });
  container.appendChild(dock);

  // =========================================================================
  // 2. FOCUSED 2-COLUMN WORKSPACE FOR THE SELECTED POKÉMON
  // =========================================================================
  const focusedBattlePos = state.activeBuilderPos;
  const focusedOrigIdx = state.teamOrder[focusedBattlePos];
  const focusedMon = reveal.playerTeam[focusedOrigIdx];
  const focusedKit =
    focusedMon.availableKits.find((k) => k.kitId === state.selectedKitIds[focusedOrigIdx]) ??
    focusedMon.availableKits[0];
  const focusedEff = getKitEffectiveDisplay(focusedKit, focusedMon, lang);

  const workspace = document.createElement("section");
  workspace.className = "bd-builder-workspace";

  // --- LEFT COLUMN: LIVE BUILD INSPECTOR ---
  const inspector = document.createElement("aside");
  inspector.className = "bd-inspector-card";

  const inspHero = document.createElement("div");
  inspHero.className = "bd-inspector-hero";
  inspHero.appendChild(createAtlasPreviewCanvas(focusedEff.png, focusedEff.json, 108, true));

  const inspHead = document.createElement("div");
  inspHead.className = "bd-inspector-head";
  const bst =
    focusedEff.stats.hp +
    focusedEff.stats.atk +
    focusedEff.stats.def +
    focusedEff.stats.spa +
    focusedEff.stats.spd +
    focusedEff.stats.spe;
  const typePillsHtml = focusedEff.types
    .map(
      (tp) =>
        `<span class="bd-type-pill" style="background:${TYPE_COLORS[tp] ?? "#555"}">${translateType(tp)}</span>`
    )
    .join("");
  inspHead.innerHTML = `
    <div class="bd-inspector-name">${focusedEff.name}</div>
    <div class="bd-type-pills" style="justify-content:flex-start;">${typePillsHtml}</div>
    <div class="bd-inspector-bst">BST ${bst}</div>
  `;
  inspHero.appendChild(inspHead);
  inspector.appendChild(inspHero);

  // Equipped Kit summary block (with rich hover tooltips on Item & Ability; no Nature)
  const specBox = document.createElement("div");
  specBox.className = "bd-inspector-specs";
  const focusedTera = focusedKit.teraType ?? focusedEff.types[0] ?? focusedMon.types[0];
  const teraSpec = focusedTera
    ? `<span class="bd-gimmick-pill" style="background:${TYPE_COLORS[focusedTera] ?? "#555"}">${translateType(focusedTera)}</span>`
    : "—";

  const makeHoverSpecRow = (label: string, value: string, desc: string) => {
    const row = document.createElement("div");
    row.className = desc ? "bd-spec-row bd-spec-hoverable" : "bd-spec-row";
    row.innerHTML = `<span>${label}</span><strong class="${desc ? "bd-spec-value-hint" : ""}">${value}</strong>`;
    if (desc) {
      const tip = document.createElement("div");
      tip.className = "bd-spec-tooltip";
      tip.innerHTML = `
        <div class="bd-spec-tt-title">${value}</div>
        <div class="bd-spec-tt-desc">${desc}</div>
      `;
      row.appendChild(tip);
    }
    return row;
  };

  specBox.appendChild(
    makeHoverSpecRow(t("itemLabel"), translateItem(focusedKit.item), getItemDesc(focusedKit.item))
  );
  specBox.appendChild(
    makeHoverSpecRow(
      t("abilityLabel"),
      translateAbility(focusedEff.ability),
      getAbilityDesc(focusedEff.ability)
    )
  );

  const teraRow = document.createElement("div");
  teraRow.className = "bd-spec-row";
  teraRow.innerHTML = `<span>${t("teraLabel")}</span><strong>${teraSpec}</strong>`;
  specBox.appendChild(teraRow);

  const evsRow = document.createElement("div");
  evsRow.className = "bd-spec-row";
  evsRow.innerHTML = `<span>${t("evsLabel")}</span><strong>${formatEvsSpread(focusedKit.evs)}</strong>`;
  specBox.appendChild(evsRow);

  inspector.appendChild(specBox);

  // 4 Type-Colored Move preview cards WITH hover tooltips!
  const movesBox = document.createElement("div");
  movesBox.className = "bd-inspector-moves";
  for (const moveEn of focusedKit.moves) {
    const meta = getMoveMeta(moveEn);
    const wrap = document.createElement("div");
    wrap.className = "bd-move-wrap";

    const pill = document.createElement("div");
    pill.className = "bd-insp-move-pill";
    pill.style.background = `linear-gradient(180deg, ${meta.typeColor} 0%, color-mix(in srgb, ${meta.typeColor} 70%, #090d1a) 100%)`;
    pill.innerHTML = `
      <span class="bd-insp-move-name">${meta.name}</span>
      ${renderMoveCategoryIconHtml(meta.category, meta.categoryLabel, "sm")}
    `;

    const powerStr = meta.basePower > 0 ? String(meta.basePower) : "—";
    const accStr = meta.accuracy === true ? "—" : `${meta.accuracy}%`;
    const tooltip = document.createElement("div");
    tooltip.className = "bd-move-tooltip";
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
      ${meta.desc ? `<div class="bd-tt-desc">${meta.desc}</div>` : ""}
    `;
    wrap.appendChild(pill);
    wrap.appendChild(tooltip);
    movesBox.appendChild(wrap);
  }
  inspector.appendChild(movesBox);

  // Live Base Stat Bars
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
      <div class="bd-stat-bar-track">
        <div class="bd-stat-bar-fill" style="width:${pct}%;background:${statBarColor(val)}"></div>
      </div>
    `;
    statsBox.appendChild(row);
  }
  inspector.appendChild(statsBox);
  workspace.appendChild(inspector);

  // --- RIGHT COLUMN: FILTERABLE SHOWDOWN KIT BROWSER ---
  const browser = document.createElement("div");
  browser.className = "bd-kit-browser";

  // Build smart filter tabs:
  // If multiple species (evolutions) or Mega forms exist -> Species & Mega filter tabs with mini sprites!
  // Otherwise -> Role filter tabs (All / Offensive / Fast / Bulky)
  const speciesMap = new Map<
    number,
    { id: number; name: string; png: string; json: string; count: number }
  >();
  let megaCount = 0;
  for (const k of focusedMon.availableKits) {
    if (k.role === "MEGA" || Boolean(k.megaForme)) megaCount++;
    const ex = speciesMap.get(k.sourcePokemonId);
    if (ex) {
      ex.count++;
    } else {
      speciesMap.set(k.sourcePokemonId, {
        id: k.sourcePokemonId,
        name: lang === "fr" ? k.sourceNameFr : k.sourceNameEn,
        png: k.sourceAssets.frontAtlasPng,
        json: k.sourceAssets.frontAtlasJson,
        count: 1,
      });
    }
  }

  const useSpeciesTabs = speciesMap.size > 1 || megaCount > 0;
  const activeFilter = state.activeKitFilter || "ALL";

  const tabsBar = document.createElement("div");
  tabsBar.className = "bd-form-tabs";

  const makeTab = (
    key: string,
    label: string,
    count: number,
    sprite?: { png: string; json: string },
    extraClass = ""
  ) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `bd-form-tab${activeFilter === key ? " bd-form-tab-active" : ""} ${extraClass}`;
    if (sprite) {
      btn.appendChild(createAtlasPreviewCanvas(sprite.png, sprite.json, 24, false));
    }
    const span = document.createElement("span");
    span.textContent = `${label} (${count})`;
    btn.appendChild(span);
    btn.addEventListener("click", () => {
      playSfx("select");
      state.activeKitFilter = key;
      onRerender();
    });
    return btn;
  };

  tabsBar.appendChild(makeTab("ALL", t("allFilter"), focusedMon.availableKits.length));

  if (useSpeciesTabs) {
    for (const sp of speciesMap.values()) {
      tabsBar.appendChild(
        makeTab(`SP:${sp.id}`, sp.name, sp.count, { png: sp.png, json: sp.json })
      );
    }
    if (megaCount > 0) {
      tabsBar.appendChild(makeTab("MEGA", t("megaFilter"), megaCount, undefined, "bd-tab-mega"));
    }
  } else {
    const offCnt = focusedMon.availableKits.filter((k) => k.role === "OFFENSIVE").length;
    const spdCnt = focusedMon.availableKits.filter((k) => k.role === "SPEED").length;
    const blkCnt = focusedMon.availableKits.filter((k) => k.role === "BULKY").length;
    if (offCnt > 0) tabsBar.appendChild(makeTab("ROLE:OFFENSIVE", t("roleOffFilter"), offCnt));
    if (spdCnt > 0) tabsBar.appendChild(makeTab("ROLE:SPEED", t("roleSpdFilter"), spdCnt));
    if (blkCnt > 0) tabsBar.appendChild(makeTab("ROLE:BULKY", t("roleBlkFilter"), blkCnt));
  }

  browser.appendChild(tabsBar);

  // Filter kits
  const filteredKits = focusedMon.availableKits.filter((k) => {
    if (activeFilter === "ALL") return true;
    if (activeFilter === "MEGA") return k.role === "MEGA" || Boolean(k.megaForme);
    if (activeFilter.startsWith("SP:")) {
      return k.sourcePokemonId === Number(activeFilter.slice(3));
    }
    if (activeFilter.startsWith("ROLE:")) {
      return k.role === activeFilter.slice(5);
    }
    return true;
  });

  const kitGrid = document.createElement("div");
  kitGrid.className = "bd-builder-kits-grid";

  for (const kit of filteredKits) {
    const isSelected = state.selectedKitIds[focusedOrigIdx] === kit.kitId;
    const isMega = kit.role === "MEGA" || Boolean(kit.megaForme);
    const eff = getKitEffectiveDisplay(kit, focusedMon, lang);
    const kitLabel = lang === "fr" ? kit.labelFr : kit.labelEn;

    const card = document.createElement("button");
    card.type = "button";
    card.className = `bd-kit-card${isSelected ? " bd-kit-selected" : ""}${
      kit.isEvolutionKit ? " bd-kit-evo" : ""
    }${isMega ? " bd-kit-mega" : ""}`;

    const topRow = document.createElement("div");
    topRow.className = "bd-kit-card-top";
    if (isMega || eff.isAlt || kit.isEvolutionKit) {
      topRow.appendChild(createAtlasPreviewCanvas(eff.png, eff.json, 38, false));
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
        ${isMega ? `<span class="bd-gimmick-pill bd-badge-mega">${t("megaShort")}</span>` : ""}
        ${eff.isAlt ? `<span class="bd-gimmick-pill bd-badge-alt">${t("ashFormBadge")}</span>` : ""}
        ${
          cardTera
            ? `<span class="bd-gimmick-pill" style="background:${TYPE_COLORS[cardTera] ?? "#555"}">${t("teraLabel")} ${translateType(cardTera)}</span>`
            : ""
        }
      </div>
    `;
    topRow.appendChild(headCol);
    card.appendChild(topRow);

    const metaLine = document.createElement("div");
    metaLine.className = "bd-kit-inline-meta";
    const itemDesc = getItemDesc(kit.item);
    const abilityDesc = getAbilityDesc(eff.ability);

    const itemSpan = document.createElement("span");
    itemSpan.className = itemDesc ? "bd-kit-meta-chip" : "";
    itemSpan.textContent = translateItem(kit.item);
    if (itemDesc) itemSpan.title = `${translateItem(kit.item)} — ${itemDesc}`;

    const sepSpan = document.createElement("span");
    sepSpan.textContent = " · ";

    const abilitySpan = document.createElement("span");
    abilitySpan.className = abilityDesc ? "bd-kit-meta-chip" : "";
    abilitySpan.textContent = translateAbility(eff.ability);
    if (abilityDesc) abilitySpan.title = `${translateAbility(eff.ability)} — ${abilityDesc}`;

    metaLine.appendChild(itemSpan);
    metaLine.appendChild(sepSpan);
    metaLine.appendChild(abilitySpan);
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
      playSfx("select");
      state.selectedKitIds[focusedOrigIdx] = kit.kitId;
      persistDraftState(reveal.date, state);
      onRerender();
    });

    kitGrid.appendChild(card);
  }

  browser.appendChild(kitGrid);
  workspace.appendChild(browser);
  container.appendChild(workspace);
}
