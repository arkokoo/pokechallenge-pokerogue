import "./styles.css";
import type {
  AuthMeResponse,
  CalendarResponse,
  DraftRevealResponse,
  MaskedChallengeResponse,
  UserProfile,
} from "./types";
import {
  fetchAuthMe,
  fetchCalendar,
  fetchChallenge,
  fetchTranslations,
  submitDraft,
  updateUserProfile,
} from "./api-client";
import {
  clearAccountStorageCache,
  clearSavedDraftRun,
  getSavedDraftRun,
  hydrateAccountStorage,
} from "./storage";
import {
  getLang,
  onLangChange,
  setLang,
  setPlayerIdentity,
  setTranslationsBundle,
  t,
} from "./i18n";
import {
  getCurrentBgmTrack,
  isAudioMuted,
  onAudioStateChange,
  playNextRandomBgm,
  playSfx,
  setAudioMuted,
  setAudioMutePersister,
  stopBgm,
  toggleAudioMuted,
} from "./audio-manager";
import {
  initRealtimeClient,
  onPresenceChange,
  reconnectRealtimeAfterAuth,
  sendRealtime,
} from "./realtime-client";
import { createPokeballIcon } from "./components/pokeball-icon";
import { createAtlasPreviewCanvas } from "./components/sprite-preview";
import { renderHomeCalendarScreen } from "./components/home-calendar";
import { renderDraftScreen, type DraftScreenState } from "./components/draft-screen";
import { renderDuelScreen } from "./components/duel-screen";
import { renderBattleScreen } from "./battle/phaser-battle-scene";
import { renderLegalFooter } from "./components/legal-modal";
import { openLoginModal, openProfileModal } from "./components/account-modal";

type ActiveScreen =
  | { kind: "calendar" }
  | { kind: "duels" }
  | { kind: "draft"; challenge: MaskedChallengeResponse; state: DraftScreenState }
  | { kind: "battle"; reveal: DraftRevealResponse; returnTo: "calendar" | "duels" };

const HOME_BACKDROP_ARENAS = [
  "plains",
  "meadow",
  "town",
  "lake",
  "forest",
  "beach",
  "metropolis",
  "space",
];

function createSoundSvg(muted: boolean): string {
  if (muted) {
    return `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" class="bd-pixel-svg">
      <path d="M2 6h3l4-3v10l-4-3H2V6z" fill="currentColor"/>
      <path d="M11 5h1v1h1v1h1v2h-1v1h-1v1h-1v-1h1V9h1V7h-1V6h-1V5z" fill="#ff6b78"/>
      <path d="M14 5h-1v1h-1v1h-1v2h1v1h1v1h1v-1h-1V9h-1V7h1V6h1V5z" fill="#ff6b78"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" class="bd-pixel-svg">
    <path d="M2 6h3l4-3v10l-4-3H2V6z" fill="currentColor"/>
    <path d="M11 5h1v6h-1V5zm2-2h1v10h-1V3z" fill="currentColor"/>
  </svg>`;
}

function createNextTrackSvg(): string {
  return `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" class="bd-pixel-svg">
    <path d="M3 3h2v10H3V3zm2 1h2v8H5V4zm2 1h2v6H7V5zm2 1h2v4H9V6zm3-3h2v10h-2V3z" fill="currentColor"/>
  </svg>`;
}

function createMusicNoteSvg(): string {
  return `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" class="bd-pixel-svg">
    <path d="M6 3h7v2H8v6a2 2 0 1 1-2-2V3zm5 2h2v5a2 2 0 1 1-2-2V5z" fill="currentColor"/>
  </svg>`;
}

function mountDynamicBackdrop(): { setArena: (arena?: string) => void } {
  const existing = document.getElementById("bd-backdrop-layer");
  if (existing) existing.remove();

  const layer = document.createElement("div");
  layer.id = "bd-backdrop-layer";
  layer.className = "bd-backdrop-layer";
  layer.setAttribute("aria-hidden", "true");

  const arenaImg = document.createElement("div");
  arenaImg.className = "bd-backdrop-arena";

  const ditherAura = document.createElement("div");
  ditherAura.className = "bd-backdrop-dither-aura";

  const gridOverlay = document.createElement("div");
  gridOverlay.className = "bd-backdrop-grid";

  const ditherMatrix = document.createElement("div");
  ditherMatrix.className = "bd-backdrop-dither-matrix";

  const particles = document.createElement("div");
  particles.className = "bd-backdrop-particles";
  for (let i = 0; i < 20; i++) {
    const mote = document.createElement("span");
    mote.className = i % 3 === 0 ? "bd-pixel-mote bd-pixel-mote-cross" : "bd-pixel-mote";
    mote.style.left = `${(i * 19 + 5) % 95}%`;
    mote.style.animationDelay = `${-((i * 1.9) % 18)}s`;
    mote.style.animationDuration = `${14 + (i % 5) * 3}s`;
    const size = i % 3 === 0 ? 6 : 4;
    mote.style.width = `${size}px`;
    mote.style.height = `${size}px`;
    particles.appendChild(mote);
  }

  const vignette = document.createElement("div");
  vignette.className = "bd-backdrop-vignette";

  layer.appendChild(arenaImg);
  layer.appendChild(ditherAura);
  layer.appendChild(gridOverlay);
  layer.appendChild(ditherMatrix);
  layer.appendChild(particles);
  layer.appendChild(vignette);
  document.body.prepend(layer);

  const defaultHomeArena =
    HOME_BACKDROP_ARENAS[Math.floor(Math.random() * HOME_BACKDROP_ARENAS.length)];

  const setArena = (arena?: string) => {
    const chosen = arena || defaultHomeArena;
    arenaImg.style.backgroundImage = `url("./images/arenas/${chosen}_bg.png")`;
  };
  setArena(defaultHomeArena);

  return { setArena };
}

export async function startBlindDraftApp(): Promise<void> {
  document.title = "Pokéchallenges";

  const [trRes, authRes] = await Promise.all([
    fetchTranslations().catch(() => null),
    fetchAuthMe().catch(() => ({ user: null, progress: {}, drafts: {} } as AuthMeResponse)),
  ]);
  if (trRes) setTranslationsBundle(trRes);

  let currentUser: UserProfile | null = authRes.user;

  const applyAccountState = (res: AuthMeResponse) => {
    currentUser = res.user;
    if (res.user) {
      hydrateAccountStorage(res.user.id, res.progress, res.drafts);
      setPlayerIdentity({
        username: res.user.username || "",
        avatarId: res.user.avatarId,
        avatarPng: res.user.avatarPng,
        avatarJson: res.user.avatarJson,
      });
      setAudioMuted(res.user.audioMuted, false);
      setAudioMutePersister((muted) => {
        void updateUserProfile({ audioMuted: muted }).catch(() => {});
      });
    } else {
      hydrateAccountStorage(null, {}, {});
      clearAccountStorageCache();
      setPlayerIdentity({
        username: "",
        avatarId: "player_m",
        avatarPng: "/images/trainer/player_m.png",
        avatarJson: "/images/trainer/player_m.json",
      });
      setAudioMutePersister(null);
    }
  };

  applyAccountState(authRes);
  initRealtimeClient();

  const backdrop = mountDynamicBackdrop();
  stopBgm();

  const appEl = document.getElementById("app") ?? document.body;
  appEl.classList.add("bd-root");
  appEl.innerHTML = "";

  const container = document.createElement("div");
  container.className = "bd-container";

  // =========================================================================
  // Topbar: Brand + Live Online Counter + Section Nav + BGM + Account + Lang
  // =========================================================================
  const topbar = document.createElement("header");
  topbar.className = "bd-topbar";

  const leftCluster = document.createElement("div");
  leftCluster.className = "bd-topbar-left";

  const brand = document.createElement("div");
  brand.className = "bd-brand";
  brand.style.cursor = "pointer";
  brand.appendChild(createPokeballIcon("MASTER_BALL", 32));
  const brandText = document.createElement("div");
  brandText.innerHTML = `<h1 class="bd-brand-title">POKÉCHALLENGES</h1>`;
  brand.appendChild(brandText);

  // Real-time online users badge (green dot + live number)
  const onlinePill = document.createElement("div");
  onlinePill.className = "bd-online-pill";
  onlinePill.innerHTML = `
    <span class="bd-online-dot" aria-hidden="true"></span>
    <span class="bd-online-count" id="bd-online-count">1</span>
  `;
  const onlineCountEl = onlinePill.querySelector<HTMLElement>("#bd-online-count")!;
  onPresenceChange((count) => {
    onlineCountEl.textContent = String(count);
    onlinePill.title = t("onlineTooltip", { n: count });
  });

  // Main Section Navigation (Calendar <-> 2v2 Duels)
  const navTabs = document.createElement("nav");
  navTabs.className = "bd-nav-tabs";
  const tabCalendar = document.createElement("button");
  tabCalendar.type = "button";
  tabCalendar.className = "bd-nav-tab";
  const tabDuels = document.createElement("button");
  tabDuels.type = "button";
  tabDuels.className = "bd-nav-tab";
  navTabs.appendChild(tabCalendar);
  navTabs.appendChild(tabDuels);

  leftCluster.appendChild(brand);
  leftCluster.appendChild(onlinePill);
  leftCluster.appendChild(navTabs);

  const rightGroup = document.createElement("div");
  rightGroup.className = "bd-topbar-controls";

  // Compact BGM Bar
  const bgmWidget = document.createElement("div");
  bgmWidget.className = "bd-bgm-bar";
  const bgmTrackPill = document.createElement("div");
  bgmTrackPill.className = "bd-bgm-track";
  const bgmNextBtn = document.createElement("button");
  bgmNextBtn.type = "button";
  bgmNextBtn.className = "bd-bgm-icon-btn";
  bgmNextBtn.innerHTML = createNextTrackSvg();
  bgmNextBtn.addEventListener("click", () => {
    playSfx("select");
    playNextRandomBgm();
  });
  const bgmMuteBtn = document.createElement("button");
  bgmMuteBtn.type = "button";
  bgmMuteBtn.className = "bd-bgm-icon-btn";
  bgmMuteBtn.addEventListener("click", () => {
    const wasMuted = isAudioMuted();
    toggleAudioMuted();
    if (wasMuted) playSfx("select");
  });

  const syncBgmUi = () => {
    const mutedNow = isAudioMuted();
    const track = getCurrentBgmTrack();
    const hasTrack = Boolean(track);
    bgmTrackPill.style.display = hasTrack ? "inline-flex" : "none";
    bgmNextBtn.style.display = hasTrack ? "inline-flex" : "none";
    if (hasTrack && track) {
      bgmTrackPill.innerHTML = `${createMusicNoteSvg()}<span>${
        mutedNow ? t("bgmMutedLabel") : track.title
      }</span>`;
    }
    bgmTrackPill.classList.toggle("bd-bgm-muted", mutedNow);
    bgmMuteBtn.innerHTML = createSoundSvg(mutedNow);
    bgmMuteBtn.title = mutedNow ? t("bgmUnmuteTitle") : t("bgmMuteTitle");
    bgmNextBtn.title = t("bgmNextTitle");
  };
  syncBgmUi();
  onAudioStateChange(syncBgmUi);

  bgmWidget.appendChild(bgmTrackPill);
  bgmWidget.appendChild(bgmNextBtn);
  bgmWidget.appendChild(bgmMuteBtn);

  // Account Pill (Sign In OR Character Avatar + Unique Username)
  const accountSlot = document.createElement("div");
  accountSlot.className = "bd-account-slot";

  // Language Toggle (ONLY setting stored in localStorage; defaults to EN)
  const langToggle = document.createElement("div");
  langToggle.className = "bd-lang-switch";
  const btnEn = document.createElement("button");
  btnEn.type = "button";
  btnEn.textContent = "EN";
  const btnFr = document.createElement("button");
  btnFr.type = "button";
  btnFr.textContent = "FR";

  const syncLangButtons = () => {
    const cur = getLang();
    btnEn.className = cur === "en" ? "bd-lang-btn bd-lang-active" : "bd-lang-btn";
    btnFr.className = cur === "fr" ? "bd-lang-btn bd-lang-active" : "bd-lang-btn";
    tabCalendar.textContent = t("navCalendar");
    tabDuels.textContent = t("navDuels");
    onlinePill.title = t("onlineTooltip", { n: Number(onlineCountEl.textContent || 1) });
  };
  btnEn.addEventListener("click", () => {
    playSfx("select");
    setLang("en");
  });
  btnFr.addEventListener("click", () => {
    playSfx("select");
    setLang("fr");
  });
  langToggle.appendChild(btnEn);
  langToggle.appendChild(btnFr);

  rightGroup.appendChild(bgmWidget);
  rightGroup.appendChild(accountSlot);
  rightGroup.appendChild(langToggle);

  topbar.appendChild(leftCluster);
  topbar.appendChild(rightGroup);
  container.appendChild(topbar);

  const viewHost = document.createElement("main");
  viewHost.className = "bd-view-host";
  container.appendChild(viewHost);

  appEl.appendChild(container);

  const legalFooter = document.createElement("footer");
  legalFooter.className = "bd-legal-footer";
  appEl.appendChild(legalFooter);

  let calendarData: CalendarResponse | null = null;
  let activeCleanup: (() => void) | null = null;
  let activeScreen: ActiveScreen = { kind: "calendar" };

  const syncNavActive = () => {
    const isDuelSection =
      activeScreen.kind === "duels" ||
      (activeScreen.kind === "battle" && activeScreen.returnTo === "duels");
    tabCalendar.classList.toggle("bd-nav-tab-active", !isDuelSection);
    tabDuels.classList.toggle("bd-nav-tab-active", isDuelSection);
  };

  const cleanupCurrentView = () => {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
  };

  const rerenderActiveScreen = () => {
    if (activeScreen.kind === "calendar") {
      void showCalendar();
    } else if (activeScreen.kind === "duels") {
      showDuels();
    } else if (activeScreen.kind === "draft") {
      cleanupCurrentView();
      activeCleanup = renderDraftScreen(
        viewHost,
        activeScreen.challenge,
        activeScreen.state,
        () => void showCalendar(),
        (reveal: DraftRevealResponse) => launchBattle(reveal, "calendar")
      );
    }
  };

  const ensureAuthenticatedAccount = (
    onReady?: () => void,
    loginOpts?: { initialError?: string; returnPath?: string }
  ): boolean => {
    if (!currentUser) {
      openLoginModal((res) => {
        applyAccountState(res);
        reconnectRealtimeAfterAuth();
        renderAccountSlot();
        if (res.user && res.user.needsUsername) {
          openProfileModal(res.user, {
            forceUsernameSetup: true,
            onUpdated: (updated) => {
              currentUser = updated;
              setPlayerIdentity({
                username: updated.username || "",
                avatarId: updated.avatarId,
                avatarPng: updated.avatarPng,
                avatarJson: updated.avatarJson,
              });
              sendRealtime({ type: "auth:refresh" });
              renderAccountSlot();
              rerenderActiveScreen();
              onReady?.();
            },
            onLoggedOut: handleLoggedOut,
          });
        } else {
          rerenderActiveScreen();
          onReady?.();
        }
      }, loginOpts);
      return false;
    }

    if (currentUser.needsUsername) {
      openProfileModal(currentUser, {
        forceUsernameSetup: true,
        onUpdated: (updated) => {
          currentUser = updated;
          setPlayerIdentity({
            username: updated.username || "",
            avatarId: updated.avatarId,
            avatarPng: updated.avatarPng,
            avatarJson: updated.avatarJson,
          });
          sendRealtime({ type: "auth:refresh" });
          renderAccountSlot();
          rerenderActiveScreen();
          onReady?.();
        },
        onLoggedOut: handleLoggedOut,
      });
      return false;
    }
    return true;
  };

  const handleLoggedOut = () => {
    applyAccountState({ user: null, progress: {}, drafts: {} });
    reconnectRealtimeAfterAuth();
    renderAccountSlot();
    void showCalendar();
  };

  const renderAccountSlot = () => {
    accountSlot.innerHTML = "";
    if (!currentUser) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bd-btn bd-btn-primary bd-btn-compact";
      btn.textContent = t("signInBtn");
      btn.addEventListener("click", () => {
        playSfx("select");
        ensureAuthenticatedAccount();
      });
      accountSlot.appendChild(btn);
      return;
    }

    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "bd-account-pill";
    pill.title = `${currentUser.username || "..."} (${currentUser.id})`;
    pill.appendChild(
      createAtlasPreviewCanvas(currentUser.avatarPng, currentUser.avatarJson, 26, false)
    );
    const nameEl = document.createElement("span");
    nameEl.className = "bd-account-name";
    nameEl.textContent = currentUser.username || t("profileTitle");
    pill.appendChild(nameEl);

    pill.addEventListener("click", () => {
      playSfx("select");
      if (!currentUser) return;
      openProfileModal(currentUser, {
        forceUsernameSetup: currentUser.needsUsername,
        onUpdated: (updated) => {
          currentUser = updated;
          setPlayerIdentity({
            username: updated.username || "",
            avatarId: updated.avatarId,
            avatarPng: updated.avatarPng,
            avatarJson: updated.avatarJson,
          });
          sendRealtime({ type: "auth:refresh" });
          renderAccountSlot();
          rerenderActiveScreen();
        },
        onLoggedOut: handleLoggedOut,
      });
    });

    accountSlot.appendChild(pill);
  };

  const showError = (msg: string, retryFn?: () => void) => {
    cleanupCurrentView();
    viewHost.innerHTML = "";
    const box = document.createElement("div");
    box.className = "bd-error-box";
    box.innerHTML = `<strong>Error:</strong> ${msg}`;
    if (retryFn) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bd-btn";
      btn.style.marginTop = "12px";
      btn.textContent = t("retry");
      btn.addEventListener("click", retryFn);
      box.appendChild(document.createElement("br"));
      box.appendChild(btn);
    }
    viewHost.appendChild(box);
  };

  const showCalendar = async () => {
    cleanupCurrentView();
    activeScreen = { kind: "calendar" };
    syncNavActive();
    backdrop.setArena();
    stopBgm();
    viewHost.innerHTML = `<div class="bd-loading-box">${t("loadingCalendar")}</div>`;
    try {
      calendarData = await fetchCalendar();
      renderHomeCalendarScreen(viewHost, calendarData, (date) => {
        playSfx("select");
        if (!ensureAuthenticatedAccount(() => void openDraftForDate(date))) return;
        void openDraftForDate(date);
      });
    } catch (err) {
      showError((err as Error).message, () => void showCalendar());
    }
  };

  const showDuels = (autoJoinCode?: string) => {
    cleanupCurrentView();
    activeScreen = { kind: "duels" };
    syncNavActive();
    backdrop.setArena("temple");
    stopBgm();
    activeCleanup = renderDuelScreen(
      viewHost,
      currentUser,
      () => {
        ensureAuthenticatedAccount(() => showDuels(autoJoinCode));
      },
      (reveal) => {
        launchBattle(reveal, "duels");
      }
    );
    if (autoJoinCode && currentUser && !currentUser.needsUsername) {
      sendRealtime({ type: "duel:join", code: autoJoinCode });
    }
  };

  const openDraftForDate = async (date: string) => {
    cleanupCurrentView();
    stopBgm();
    viewHost.innerHTML = `<div class="bd-loading-box">${t("loadingChallenge")}</div>`;
    try {
      const challenge = await fetchChallenge(date);
      backdrop.setArena(challenge.arena);
      const saved = getSavedDraftRun(date);

      let state: DraftScreenState = {
        roundIndex: 0,
        selectedSlots: [],
        roundReveals: [],
        draftCompleted: false,
        reveal: null,
        selectedKitIds: [],
        teamOrder: [],
      };

      if (saved) {
        const restoredReveals = (saved.roundReveals ?? []).map((r) => r ?? undefined);
        const allPicked =
          saved.selectedSlots.length === challenge.teamSize &&
          saved.selectedSlots.every((s) => Number.isInteger(s) && s >= 0 && s < challenge.poolSize);

        if (allPicked && saved.draftCompleted) {
          try {
            const reveal = await submitDraft(date, saved.selectedSlots);
            const validKitIds = reveal.playerTeam.map((mon, idx) => {
              const savedKit = saved.selectedKitIds[idx];
              return savedKit && mon.availableKits.some((k) => k.kitId === savedKit)
                ? savedKit
                : mon.selectedKitId;
            });
            const validOrder =
              saved.teamOrder.length === reveal.playerTeam.length &&
              new Set(saved.teamOrder).size === reveal.playerTeam.length
                ? saved.teamOrder
                : reveal.playerTeam.map((_, i) => i);

            state = {
              roundIndex: challenge.teamSize - 1,
              selectedSlots: saved.selectedSlots,
              roundReveals: restoredReveals,
              draftCompleted: true,
              reveal,
              selectedKitIds: validKitIds,
              teamOrder: validOrder,
            };
          } catch {
            clearSavedDraftRun(date);
          }
        } else if (saved.selectedSlots.length > 0) {
          const nextRound = Math.min(saved.roundIndex, challenge.teamSize - 1);
          state = {
            roundIndex: nextRound,
            selectedSlots: saved.selectedSlots,
            roundReveals: restoredReveals,
            draftCompleted: false,
            reveal: null,
            selectedKitIds: [],
            teamOrder: [],
          };
        }
      }

      activeScreen = { kind: "draft", challenge, state };
      syncNavActive();
      activeCleanup = renderDraftScreen(
        viewHost,
        challenge,
        state,
        () => void showCalendar(),
        (reveal: DraftRevealResponse) => launchBattle(reveal, "calendar")
      );
    } catch (err) {
      showError((err as Error).message, () => void showCalendar());
    }
  };

  const launchBattle = (reveal: DraftRevealResponse, returnTo: "calendar" | "duels") => {
    cleanupCurrentView();
    activeScreen = { kind: "battle", reveal, returnTo };
    syncNavActive();
    backdrop.setArena(reveal.arena);
    const todayParis = calendarData?.today ?? reveal.date;
    activeCleanup = renderBattleScreen(
      viewHost,
      reveal,
      todayParis,
      () => {
        if (returnTo === "duels") {
          showDuels();
        } else {
          void showCalendar();
        }
      },
      (date) => void openDraftForDate(date),
      returnTo === "duels"
        ? (won) => {
            sendRealtime({ type: "duel:game_result", won });
          }
        : undefined
    );
  };

  const syncLegalFooter = () => {
    renderLegalFooter(legalFooter, () => {
      void showCalendar();
    });
  };

  syncLangButtons();
  renderAccountSlot();
  syncLegalFooter();

  onLangChange(() => {
    syncLangButtons();
    syncBgmUi();
    renderAccountSlot();
    syncLegalFooter();
    rerenderActiveScreen();
  });

  brand.addEventListener("click", () => {
    playSfx("select");
    void showCalendar();
  });

  tabCalendar.addEventListener("click", () => {
    playSfx("select");
    if (activeScreen.kind !== "calendar") void showCalendar();
  });

  tabDuels.addEventListener("click", () => {
    playSfx("select");
    if (activeScreen.kind !== "duels") showDuels();
  });

  // Handle OAuth error redirects (?auth_error=...) and clickable invite links (?duel=ABCDEF)
  const urlParams = new URLSearchParams(window.location.search);
  const authErrorCode = urlParams.get("auth_error")?.trim() || null;
  const inviteCode = urlParams.get("duel")?.trim().toUpperCase() || null;

  const formatAuthError = (code: string): string => {
    if (code.endsWith("_cancelled")) return t("authErrorCancelled");
    if (code.endsWith("_state")) return t("authErrorState");
    return t("authErrorFailed");
  };

  if (inviteCode) {
    window.history.replaceState({}, "", window.location.pathname);
    if (currentUser && !currentUser.needsUsername) {
      showDuels(inviteCode);
    } else {
      showDuels(inviteCode);
      ensureAuthenticatedAccount(() => showDuels(inviteCode), {
        returnPath: `/?duel=${encodeURIComponent(inviteCode)}`,
        ...(authErrorCode ? { initialError: formatAuthError(authErrorCode) } : {}),
      });
    }
    return;
  }

  if (authErrorCode) {
    window.history.replaceState({}, "", window.location.pathname);
  }

  // If user returned from OAuth callback without a username yet, open profile setup immediately!
  if (currentUser && currentUser.needsUsername) {
    ensureAuthenticatedAccount();
  } else if (!currentUser && authErrorCode) {
    ensureAuthenticatedAccount(undefined, {
      initialError: formatAuthError(authErrorCode),
    });
  }

  await showCalendar();
}
