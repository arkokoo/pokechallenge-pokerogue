import {
  API_BASE_URL,
  devLogin,
  fetchAuthProviders,
  fetchAvatars,
  logoutAccount,
  updateUserProfile,
} from "../api-client";
import { playSfx } from "../audio-manager";
import { getLang, t } from "../i18n";
import type { AuthMeResponse, AuthProvider, AvatarOption, UserProfile } from "../types";
import { createAtlasPreviewCanvas } from "./sprite-preview";

let cachedAvatars: AvatarOption[] | null = null;

async function loadAvatarsOnce(): Promise<AvatarOption[]> {
  if (!cachedAvatars) {
    cachedAvatars = await fetchAvatars();
  }
  return cachedAvatars;
}

function createDiscordSvg(): string {
  return `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="flex-shrink:0;">
    <path fill="currentColor" d="M19.54 5.33A16.2 16.2 0 0 0 15.5 4.1c-.18.31-.38.73-.52 1.06a15 15 0 0 0-5.96 0c-.14-.33-.35-.75-.53-1.06a16.2 16.2 0 0 0-4.04 1.24C1.9 9.13 1.21 12.83 1.55 16.48a16.4 16.4 0 0 0 4.95 2.5c.4-.55.76-1.13 1.06-1.75-.58-.22-1.14-.49-1.67-.8.14-.1.28-.21.41-.32 3.22 1.49 6.72 1.49 9.9 0 .14.11.27.22.41.32-.53.31-1.09.58-1.68.8.3.62.66 1.2 1.06 1.75a16.3 16.3 0 0 0 4.96-2.5c.41-4.23-.7-7.9-2.41-11.15zM8.68 14.23c-.97 0-1.76-.89-1.76-1.98s.78-1.98 1.76-1.98c.99 0 1.78.9 1.76 1.98 0 1.09-.78 1.98-1.76 1.98zm6.64 0c-.97 0-1.76-.89-1.76-1.98s.78-1.98 1.76-1.98c.99 0 1.78.9 1.76 1.98 0 1.09-.77 1.98-1.76 1.98z"/>
  </svg>`;
}

function createGoogleSvg(): string {
  return `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="flex-shrink:0;">
    <path fill="#ffffff" d="M21.35 11.1H12v2.92h5.36c-.23 1.49-1.66 4.37-5.36 4.37-3.22 0-5.85-2.67-5.85-5.95s2.63-5.95 5.85-5.95c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.69 3.95 14.56 3 12 3 7.03 3 3 7.03 3 12s4.03 9 9 9c5.2 0 8.65-3.65 8.65-8.8 0-.59-.06-1.04-.15-1.1z"/>
  </svg>`;
}

export interface OpenLoginModalOptions {
  initialError?: string;
  returnPath?: string;
}

export function openLoginModal(
  onLoggedIn: (res: AuthMeResponse) => void,
  opts?: OpenLoginModalOptions
): void {
  const existing = document.getElementById("bd-auth-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "bd-auth-overlay";
  overlay.className = "bd-legal-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const modal = document.createElement("div");
  modal.className = "bd-legal-modal bd-auth-modal";

  const head = document.createElement("div");
  head.className = "bd-legal-head";
  head.innerHTML = `<h3 class="bd-legal-title">${t("signInTitle")}</h3>`;
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "bd-legal-close";
  closeBtn.textContent = "X";
  head.appendChild(closeBtn);
  modal.appendChild(head);

  const body = document.createElement("div");
  body.className = "bd-legal-body bd-auth-body";
  body.innerHTML = `<p class="bd-auth-desc">${t("signInDesc")}</p>`;

  const providersBox = document.createElement("div");
  providersBox.className = "bd-auth-providers";

  const errEl = document.createElement("div");
  errEl.className = "bd-auth-error";
  errEl.style.display = "none";

  const showError = (msg: string) => {
    errEl.textContent = msg;
    errEl.style.display = "block";
  };

  if (opts?.initialError) {
    showError(opts.initialError);
  }

  const buildOAuthUrl = (provider: AuthProvider): string => {
    const base = `${API_BASE_URL}/api/auth/${provider}`;
    const candidate =
      opts?.returnPath ||
      (window.location.search ? `${window.location.pathname}${window.location.search}` : "");
    if (candidate && candidate.startsWith("/") && !candidate.startsWith("//") && candidate !== "/") {
      return `${base}?next=${encodeURIComponent(candidate)}`;
    }
    return base;
  };

  const close = () => {
    window.removeEventListener("keydown", onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };

  void fetchAuthProviders().then((cfg) => {
    providersBox.innerHTML = "";

    let devProvider: AuthProvider | null = null;
    const devForm = document.createElement("form");
    devForm.className = "bd-dev-auth-form";
    devForm.style.display = "none";

    const devHint = document.createElement("p");
    devHint.className = "bd-dev-auth-hint";
    devHint.textContent = t("devAuthHint");

    const devRow = document.createElement("div");
    devRow.className = "bd-dev-auth-row";
    const devInput = document.createElement("input");
    devInput.type = "text";
    devInput.className = "bd-input";
    devInput.placeholder = t("devHandlePlaceholder");
    devInput.maxLength = 40;
    devInput.required = true;

    const devSubmit = document.createElement("button");
    devSubmit.type = "submit";
    devSubmit.className = "bd-btn bd-btn-primary";
    devSubmit.textContent = t("signInBtn");
    devRow.appendChild(devInput);
    devRow.appendChild(devSubmit);
    devForm.appendChild(devHint);
    devForm.appendChild(devRow);

    devForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!devProvider) return;
      errEl.style.display = "none";
      devSubmit.disabled = true;
      try {
        const res = await devLogin(devProvider, devInput.value.trim());
        playSfx("select");
        close();
        onLoggedIn(res);
      } catch (err) {
        devSubmit.disabled = false;
        showError((err as Error).message);
      }
    });

    const discordBtn = document.createElement("button");
    discordBtn.type = "button";
    discordBtn.className = "bd-btn bd-oauth-btn bd-oauth-discord";
    discordBtn.innerHTML = `${createDiscordSvg()}<span>${t("continueDiscord")}</span>`;
    discordBtn.addEventListener("click", () => {
      playSfx("select");
      if (cfg.discordConfigured) {
        window.location.href = buildOAuthUrl("discord");
      } else if (cfg.allowDevAuth) {
        devProvider = "discord";
        devForm.style.display = "flex";
        devSubmit.textContent = t("continueDiscord");
        devInput.focus();
      } else {
        showError(t("oauthNotConfigured", { provider: "Discord" }));
      }
    });

    const googleBtn = document.createElement("button");
    googleBtn.type = "button";
    googleBtn.className = "bd-btn bd-oauth-btn bd-oauth-google";
    googleBtn.innerHTML = `${createGoogleSvg()}<span>${t("continueGoogle")}</span>`;
    googleBtn.addEventListener("click", () => {
      playSfx("select");
      if (cfg.googleConfigured) {
        window.location.href = buildOAuthUrl("google");
      } else if (cfg.allowDevAuth) {
        devProvider = "google";
        devForm.style.display = "flex";
        devSubmit.textContent = t("continueGoogle");
        devInput.focus();
      } else {
        showError(t("oauthNotConfigured", { provider: "Google" }));
      }
    });

    providersBox.appendChild(discordBtn);
    providersBox.appendChild(googleBtn);
    providersBox.appendChild(devForm);
  });

  body.appendChild(providersBox);
  body.appendChild(errEl);
  modal.appendChild(body);
  overlay.appendChild(modal);

  closeBtn.addEventListener("click", () => {
    playSfx("select");
    close();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
}

export function openProfileModal(
  user: UserProfile,
  opts: {
    forceUsernameSetup?: boolean;
    onUpdated: (updated: UserProfile) => void;
    onLoggedOut: () => void;
  }
): void {
  const existing = document.getElementById("bd-profile-overlay");
  if (existing) existing.remove();

  const lang = getLang();
  let selectedAvatarId = user.avatarId;
  let searchQuery = "";

  const overlay = document.createElement("div");
  overlay.id = "bd-profile-overlay";
  overlay.className = "bd-legal-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const modal = document.createElement("div");
  modal.className = "bd-legal-modal bd-profile-modal";

  const head = document.createElement("div");
  head.className = "bd-legal-head";
  head.innerHTML = `<h3 class="bd-legal-title">${
    opts.forceUsernameSetup ? t("profileSetupTitle") : t("profileTitle")
  }</h3>`;

  const close = () => {
    if (opts.forceUsernameSetup && !user.username) return;
    window.removeEventListener("keydown", onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };

  if (!opts.forceUsernameSetup) {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "bd-legal-close";
    closeBtn.textContent = "X";
    closeBtn.addEventListener("click", () => {
      playSfx("select");
      close();
    });
    head.appendChild(closeBtn);
  }
  modal.appendChild(head);

  const body = document.createElement("div");
  body.className = "bd-legal-body bd-profile-body";

  // Top ID + Preview bar
  const metaRow = document.createElement("div");
  metaRow.className = "bd-profile-meta-row";

  const previewStage = document.createElement("div");
  previewStage.className = "bd-profile-preview-stage";

  const infoCol = document.createElement("div");
  infoCol.className = "bd-profile-info-col";
  infoCol.innerHTML = `
    <div class="bd-profile-provider-badge bd-provider-${user.provider}">
      ${user.provider === "discord" ? "DISCORD" : "GOOGLE"}
    </div>
    <div class="bd-profile-uid">
      <span>${t("uniqueIdLabel")}:</span> <code>${user.id}</code>
    </div>
  `;

  const usernameField = document.createElement("div");
  usernameField.className = "bd-field";
  const usernameLbl = document.createElement("label");
  usernameLbl.className = "bd-field-label";
  usernameLbl.textContent = t("usernameLabel");
  const usernameInput = document.createElement("input");
  usernameInput.type = "text";
  usernameInput.className = "bd-input";
  usernameInput.placeholder = t("usernamePlaceholder");
  usernameInput.value = user.username || "";
  usernameInput.maxLength = 20;
  usernameField.appendChild(usernameLbl);
  usernameField.appendChild(usernameInput);
  infoCol.appendChild(usernameField);

  metaRow.appendChild(previewStage);
  metaRow.appendChild(infoCol);
  body.appendChild(metaRow);

  // Avatar Picker Section
  const avatarSection = document.createElement("div");
  avatarSection.className = "bd-avatar-section";

  const avatarHead = document.createElement("div");
  avatarHead.className = "bd-avatar-head";
  const avatarLbl = document.createElement("span");
  avatarLbl.className = "bd-field-label";
  avatarLbl.textContent = t("avatarPickerLabel");
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.className = "bd-input bd-input-sm";
  searchInput.placeholder = t("avatarSearchPlaceholder");
  avatarHead.appendChild(avatarLbl);
  avatarHead.appendChild(searchInput);
  avatarSection.appendChild(avatarHead);

  const avatarGrid = document.createElement("div");
  avatarGrid.className = "bd-avatar-grid";
  avatarSection.appendChild(avatarGrid);
  body.appendChild(avatarSection);

  const errEl = document.createElement("div");
  errEl.className = "bd-auth-error";
  errEl.style.display = "none";
  body.appendChild(errEl);

  const actions = document.createElement("div");
  actions.className = "bd-profile-actions";

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "bd-btn bd-btn-primary";
  saveBtn.textContent = t("saveProfileBtn");

  const logoutBtn = document.createElement("button");
  logoutBtn.type = "button";
  logoutBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
  logoutBtn.textContent = t("logoutBtn");
  logoutBtn.addEventListener("click", async () => {
    playSfx("select");
    await logoutAccount();
    window.removeEventListener("keydown", onKey);
    overlay.remove();
    opts.onLoggedOut();
  });

  actions.appendChild(logoutBtn);
  actions.appendChild(saveBtn);
  body.appendChild(actions);

  modal.appendChild(body);
  overlay.appendChild(modal);

  let allAvatars: AvatarOption[] = [];

  const renderPreview = () => {
    previewStage.innerHTML = "";
    const active =
      allAvatars.find((a) => a.id === selectedAvatarId) ?? {
        id: user.avatarId,
        spritePng: user.avatarPng,
        spriteJson: user.avatarJson,
        nameFr: "",
        nameEn: "",
        category: "player" as const,
      };
    previewStage.appendChild(
      createAtlasPreviewCanvas(active.spritePng, active.spriteJson, 96, true)
    );
  };

  const renderGrid = () => {
    avatarGrid.innerHTML = "";
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? allAvatars.filter(
          (a) =>
            a.nameFr.toLowerCase().includes(q) ||
            a.nameEn.toLowerCase().includes(q) ||
            a.id.toLowerCase().includes(q)
        )
      : allAvatars.slice(0, 60);

    // Ensure currently selected avatar is always visible
    if (
      selectedAvatarId &&
      !filtered.some((a) => a.id === selectedAvatarId)
    ) {
      const sel = allAvatars.find((a) => a.id === selectedAvatarId);
      if (sel) filtered.unshift(sel);
    }

    for (const av of filtered) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `bd-avatar-card${av.id === selectedAvatarId ? " bd-avatar-selected" : ""}`;
      card.appendChild(createAtlasPreviewCanvas(av.spritePng, av.spriteJson, 54, false));
      const lbl = document.createElement("span");
      lbl.className = "bd-avatar-name";
      lbl.textContent = lang === "fr" ? av.nameFr : av.nameEn;
      card.appendChild(lbl);
      card.addEventListener("click", () => {
        playSfx("select");
        selectedAvatarId = av.id;
        renderPreview();
        renderGrid();
      });
      avatarGrid.appendChild(card);
    }
  };

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    renderGrid();
  });

  saveBtn.addEventListener("click", async () => {
    errEl.style.display = "none";
    const uname = usernameInput.value.trim();
    if (!uname) {
      errEl.textContent = t("usernameLabel");
      errEl.style.display = "block";
      return;
    }
    saveBtn.disabled = true;
    try {
      const updated = await updateUserProfile({
        username: uname,
        avatarId: selectedAvatarId,
      });
      playSfx("select");
      window.removeEventListener("keydown", onKey);
      overlay.remove();
      opts.onUpdated(updated);
    } catch (err) {
      saveBtn.disabled = false;
      errEl.textContent = (err as Error).message;
      errEl.style.display = "block";
    }
  });

  renderPreview();
  void loadAvatarsOnce().then((list) => {
    allAvatars = list;
    renderPreview();
    renderGrid();
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
  if (opts.forceUsernameSetup) {
    usernameInput.focus();
  }
}
