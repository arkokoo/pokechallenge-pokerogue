import { clearAccountData } from "../api-client";
import { getLang } from "../i18n";
import { LEGAL_INFO } from "../legal-config";
import { playSfx } from "../audio-manager";
import { clearAccountStorageCache } from "../storage";

export type LegalTab = "mentions" | "privacy" | "credits";

function renderTabContent(tab: LegalTab, lang: "fr" | "en", onDataCleared: () => void): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "bd-legal-content";

  const blank = (val: string) =>
    val.startsWith("[")
      ? `<span class="bd-legal-blank">${val}</span>`
      : `<span>${val}</span>`;

  if (tab === "mentions") {
    if (lang === "fr") {
      wrap.innerHTML = `
        <p class="bd-legal-updated">Dernière mise à jour : ${blank(LEGAL_INFO.lastUpdated)}</p>

        <h4>1. Éditeur du site (LCEN)</h4>
        <p>Conformément à l'article 6 de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l'économie numérique (LCEN) :</p>
        <ul class="bd-legal-list">
          <li><strong>Site :</strong> ${LEGAL_INFO.siteName} — ${blank(LEGAL_INFO.siteUrl)}</li>
          <li><strong>Éditeur :</strong> ${blank(LEGAL_INFO.publisherName)}</li>
          <li><strong>Adresse :</strong> ${blank(LEGAL_INFO.publisherAddress)}</li>
          <li><strong>Contact :</strong> ${blank(LEGAL_INFO.publisherEmail)}</li>
          <li><strong>Directeur de la publication :</strong> ${blank(LEGAL_INFO.publicationDirector)}</li>
        </ul>

        <h4>2. Hébergement</h4>
        <ul class="bd-legal-list">
          <li><strong>Hébergeur :</strong> ${blank(LEGAL_INFO.hostName)}</li>
          <li><strong>Adresse :</strong> ${blank(LEGAL_INFO.hostAddress)}</li>
          <li><strong>Contact :</strong> ${blank(LEGAL_INFO.hostContact)}</li>
        </ul>

        <h4>3. Propriété intellectuelle &amp; Non-affiliation</h4>
        <p>
          <strong>${LEGAL_INFO.siteName}</strong> est un projet fan indépendant à but non lucratif.
          Pokémon ainsi que tous les noms, personnages, sprites, cris, musiques et marques associés
          sont des marques déposées et la propriété exclusive de <strong>Nintendo</strong>,
          <strong>Creatures Inc.</strong>, <strong>GAME FREAK Inc.</strong> et
          <strong>The Pokémon Company</strong>. Ce site n'est ni affilié, ni sponsorisé, ni approuvé
          par ces sociétés.
        </p>

        <h4>4. Responsabilité</h4>
        <p>
          Le site est fourni « en l'état » à des fins de divertissement. L'éditeur ne saurait être
          tenu responsable d'une interruption temporaire du service ou d'une perte de progression
          enregistrée localement dans le navigateur.
        </p>
      `;
    } else {
      wrap.innerHTML = `
        <p class="bd-legal-updated">Last updated: ${blank(LEGAL_INFO.lastUpdated)}</p>

        <h4>1. Site Publisher</h4>
        <ul class="bd-legal-list">
          <li><strong>Site:</strong> ${LEGAL_INFO.siteName} — ${blank(LEGAL_INFO.siteUrl)}</li>
          <li><strong>Publisher:</strong> ${blank(LEGAL_INFO.publisherName)}</li>
          <li><strong>Address:</strong> ${blank(LEGAL_INFO.publisherAddress)}</li>
          <li><strong>Contact:</strong> ${blank(LEGAL_INFO.publisherEmail)}</li>
          <li><strong>Publication Director:</strong> ${blank(LEGAL_INFO.publicationDirector)}</li>
        </ul>

        <h4>2. Hosting Provider</h4>
        <ul class="bd-legal-list">
          <li><strong>Host:</strong> ${blank(LEGAL_INFO.hostName)}</li>
          <li><strong>Address:</strong> ${blank(LEGAL_INFO.hostAddress)}</li>
          <li><strong>Contact:</strong> ${blank(LEGAL_INFO.hostContact)}</li>
        </ul>

        <h4>3. Intellectual Property &amp; Non-Affiliation</h4>
        <p>
          <strong>${LEGAL_INFO.siteName}</strong> is an independent, non-commercial fan project.
          Pokémon and all associated names, sprites, cries, music, and trademarks are the exclusive
          property of <strong>Nintendo</strong>, <strong>Creatures Inc.</strong>,
          <strong>GAME FREAK Inc.</strong>, and <strong>The Pokémon Company</strong>. This website is
          not affiliated with, endorsed, or sponsored by any of these entities.
        </p>

        <h4>4. Disclaimer</h4>
        <p>
          This service is provided "as is" for entertainment purposes. The publisher cannot be held
          liable for temporary downtime or loss of local browser progress.
        </p>
      `;
    }
    return wrap;
  }

  if (tab === "privacy") {
    if (lang === "fr") {
      wrap.innerHTML = `
        <p class="bd-legal-updated">Dernière mise à jour : ${blank(LEGAL_INFO.lastUpdated)}</p>

        <h4>1. Données collectées (Mode Invité uniquement)</h4>
        <p>
          Ce site fonctionne sans création de compte. Aucune donnée personnelle nominative n'est
          demandée, vendue ou transmise à des tiers. Aucun traceur publicitaire ni outil d'analytics
          tiers n'est installé.
        </p>

        <h4>2. Stockage local technique (localStorage — Exempté CNIL)</h4>
        <p>
          Pour assurer le fonctionnement du jeu, seules des données strictement techniques sont
          stockées localement dans votre navigateur (<code>localStorage</code>) :
        </p>
        <ul class="bd-legal-list">
          <li>Progression du calendrier quotidien (médailles et nombre d'essais).</li>
          <li>Verrouillage local des choix de draft et de kits du défi en cours.</li>
          <li>Préférences d'interface : langue (<code>FR/EN</code>), avatar dresseur (<code>M/F</code>) et état sonore muet.</li>
        </ul>
        <p>
          Conformément aux recommandations de la CNIL (article 82 de la loi Informatique et Libertés),
          ce stockage strictement nécessaire au service demandé est exempté de bandeau de consentement.
        </p>

        <h4>3. Vos droits (RGPD)</h4>
        <p>
          Conformément au Règlement (UE) 2016/679 (RGPD), vous disposez d'un droit d'accès, de
          rectification et d'effacement. Vous pouvez supprimer instantanément l'ensemble de vos données
          locales ci-dessous, ou contacter le responsable à : ${blank(LEGAL_INFO.privacyContactEmail)}.
        </p>
      `;
    } else {
      wrap.innerHTML = `
        <p class="bd-legal-updated">Last updated: ${blank(LEGAL_INFO.lastUpdated)}</p>

        <h4>1. Data Collected (Guest Mode Only)</h4>
        <p>
          This site requires no account registration. No personal data is collected, sold, or shared
          with third parties. No advertising trackers or third-party analytics scripts are used.
        </p>

        <h4>2. Strictly Necessary Local Storage (localStorage)</h4>
        <p>
          To provide core gameplay functionality, only strictly necessary technical state is stored
          locally in your browser (<code>localStorage</code>):
        </p>
        <ul class="bd-legal-list">
          <li>Daily calendar progress (medals and attempt counts).</li>
          <li>Active daily challenge draft &amp; kit selections.</li>
          <li>Interface preferences: language (<code>FR/EN</code>), trainer avatar (<code>M/F</code>), and audio mute state.</li>
        </ul>

        <h4>3. Your Rights (GDPR)</h4>
        <p>
          Under Regulation (EU) 2016/679 (GDPR), you have the right to access, rectify, and erase your
          data. You can wipe all local browser data below at any time, or contact:
          ${blank(LEGAL_INFO.privacyContactEmail)}.
        </p>
      `;
    }

    const actions = document.createElement("div");
    actions.className = "bd-legal-privacy-actions";

    const wipeBtn = document.createElement("button");
    wipeBtn.type = "button";
    wipeBtn.className = "bd-btn bd-btn-danger bd-btn-compact";
    wipeBtn.textContent =
      lang === "fr" ? "Effacer mes données locales" : "Erase my local data";

    let armed = false;
    wipeBtn.addEventListener("click", async () => {
      playSfx("select");
      if (!armed) {
        armed = true;
        wipeBtn.textContent =
          lang === "fr"
            ? "Confirmer la suppression ?"
            : "Confirm data erasure?";
        return;
      }
      try {
        await clearAccountData();
        clearAccountStorageCache();
      } catch {
        // ignore
      }
      wipeBtn.disabled = true;
      wipeBtn.textContent =
        lang === "fr" ? "Données du compte effacées" : "Account data erased";
      onDataCleared();
    });

    actions.appendChild(wipeBtn);
    wrap.appendChild(actions);
    return wrap;
  }

  // Credits & Open Source Licenses tab
  if (lang === "fr") {
    wrap.innerHTML = `
      <h4>Projets Open Source &amp; Attributions</h4>
      <ul class="bd-legal-list">
        <li>
          <strong>PokéRogue</strong> (Pagefault Games) — Licence <strong>AGPL-3.0</strong>.<br/>
          Sprites, animations de combat, arènes, polices pixel-art, effets sonores, musiques et éléments d'interface.
        </li>
        <li>
          <strong>Pokémon Showdown</strong> (Smogon / Guangcong Luo) — Licence <strong>MIT</strong>.<br/>
          Moteur de simulation de combat et sets compétitifs.
        </li>
        <li>
          <strong>PokéAPI</strong> — Licence <strong>BSD-3-Clause</strong>.<br/>
          Noms et descriptions Pokédex FR/EN.
        </li>
        <li>
          <strong>Phaser</strong> — Licence <strong>MIT</strong>.<br/>
          Moteur de rendu Canvas / WebGL de la scène de combat.
        </li>
      </ul>

      <h4>Code source (Conformité AGPL-3.0)</h4>
      <p>
        Conformément à la licence GNU AGPL-3.0 de PokéRogue, le code source complet de l'application
        et ses modifications sont mis à disposition à l'adresse :
        ${blank(LEGAL_INFO.sourceRepoUrl)}.
      </p>
    `;
  } else {
    wrap.innerHTML = `
      <h4>Open Source Projects &amp; Attributions</h4>
      <ul class="bd-legal-list">
        <li>
          <strong>PokéRogue</strong> (Pagefault Games) — <strong>AGPL-3.0</strong> License.<br/>
          Sprites, battle animations, arenas, pixel-art fonts, SFX, music, and UI assets.
        </li>
        <li>
          <strong>Pokémon Showdown</strong> (Smogon / Guangcong Luo) — <strong>MIT</strong> License.<br/>
          Battle simulation engine and competitive sets.
        </li>
        <li>
          <strong>PokéAPI</strong> — <strong>BSD-3-Clause</strong> License.<br/>
          FR/EN Pokédex names and descriptions.
        </li>
        <li>
          <strong>Phaser</strong> — <strong>MIT</strong> License.<br/>
          Battle stage Canvas / WebGL engine.
        </li>
      </ul>

      <h4>Source Code (AGPL-3.0 Compliance)</h4>
      <p>
        In accordance with PokéRogue's GNU AGPL-3.0 license, the full application source code and
        modifications are made available at: ${blank(LEGAL_INFO.sourceRepoUrl)}.
      </p>
    `;
  }
  return wrap;
}

export function openLegalModal(initialTab: LegalTab, onDataCleared?: () => void): void {
  const existing = document.getElementById("bd-legal-overlay");
  if (existing) existing.remove();

  const lang = getLang();
  let activeTab: LegalTab = initialTab;

  const overlay = document.createElement("div");
  overlay.id = "bd-legal-overlay";
  overlay.className = "bd-legal-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const modal = document.createElement("div");
  modal.className = "bd-legal-modal";

  const head = document.createElement("div");
  head.className = "bd-legal-head";

  const title = document.createElement("h3");
  title.className = "bd-legal-title";
  title.textContent =
    lang === "fr" ? "Informations légales & Conformité" : "Legal Notice & Compliance";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "bd-legal-close";
  closeBtn.textContent = "X";
  closeBtn.setAttribute("aria-label", lang === "fr" ? "Fermer" : "Close");

  head.appendChild(title);
  head.appendChild(closeBtn);
  modal.appendChild(head);

  const tabsBar = document.createElement("div");
  tabsBar.className = "bd-legal-tabs";

  const body = document.createElement("div");
  body.className = "bd-legal-body";

  const tabDefs: { id: LegalTab; fr: string; en: string }[] = [
    { id: "mentions", fr: "Mentions légales", en: "Legal Notice" },
    { id: "privacy", fr: "Confidentialité (RGPD)", en: "Privacy (GDPR)" },
    { id: "credits", fr: "Crédits & Licences", en: "Credits & Licenses" },
  ];

  const renderActive = () => {
    tabsBar.innerHTML = "";
    for (const td of tabDefs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `bd-legal-tab${activeTab === td.id ? " bd-legal-tab-active" : ""}`;
      btn.textContent = lang === "fr" ? td.fr : td.en;
      btn.addEventListener("click", () => {
        playSfx("select");
        activeTab = td.id;
        renderActive();
      });
      tabsBar.appendChild(btn);
    }
    body.innerHTML = "";
    body.appendChild(renderTabContent(activeTab, lang, () => onDataCleared?.()));
  };

  renderActive();
  modal.appendChild(tabsBar);
  modal.appendChild(body);
  overlay.appendChild(modal);

  const close = () => {
    window.removeEventListener("keydown", onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };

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

export function renderLegalFooter(container: HTMLElement, onDataCleared?: () => void): void {
  const lang = getLang();
  container.innerHTML = "";

  const linksRow = document.createElement("div");
  linksRow.className = "bd-legal-links";

  const links: { tab: LegalTab; fr: string; en: string }[] = [
    { tab: "mentions", fr: "Mentions légales", en: "Legal Notice" },
    { tab: "privacy", fr: "Confidentialité & RGPD", en: "Privacy & GDPR" },
    { tab: "credits", fr: "Crédits & Licences", en: "Credits & Licenses" },
  ];

  links.forEach((lk, idx) => {
    if (idx > 0) {
      const dot = document.createElement("span");
      dot.className = "bd-legal-sep";
      dot.textContent = "·";
      linksRow.appendChild(dot);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bd-legal-link";
    btn.textContent = lang === "fr" ? lk.fr : lk.en;
    btn.addEventListener("click", () => {
      playSfx("select");
      openLegalModal(lk.tab, onDataCleared);
    });
    linksRow.appendChild(btn);
  });

  const disclaimer = document.createElement("p");
  disclaimer.className = "bd-legal-disclaimer";
  disclaimer.textContent =
    lang === "fr"
      ? "Projet fan non officiel et non lucratif — Pokémon (c) Nintendo / Creatures Inc. / GAME FREAK Inc. Non affilié."
      : "Unofficial non-commercial fan project — Pokémon (c) Nintendo / Creatures Inc. / GAME FREAK Inc. Not affiliated.";

  container.appendChild(linksRow);
  container.appendChild(disclaimer);
}
