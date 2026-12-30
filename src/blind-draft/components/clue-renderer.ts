import { getAbilityDesc, getMoveMeta, t, translateAbility } from "../i18n";
import { renderMoveCategoryIconHtml } from "./type-badges";

/**
 * Renders the 4-move clue grid for the MOVESET clue mode.
 * Each move pill is colored by its official type with category icon and hover tooltip.
 */
export function createMovesetClueEl(moves: string[]): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "bd-clue-moves-box";

  const head = document.createElement("div");
  head.className = "bd-clue-section-label";
  head.textContent = t("duelModeMoveset");
  wrap.appendChild(head);

  const grid = document.createElement("div");
  grid.className = "bd-clue-moves-grid";

  for (const moveEn of moves.slice(0, 4)) {
    const meta = getMoveMeta(moveEn);
    const cell = document.createElement("div");
    cell.className = "bd-move-wrap";

    const pill = document.createElement("div");
    pill.className = "bd-clue-move-pill";
    pill.style.background = `linear-gradient(180deg, ${meta.typeColor} 0%, color-mix(in srgb, ${meta.typeColor} 68%, #090d1a) 100%)`;
    pill.innerHTML = `
      <span class="bd-clue-move-name">${meta.name}</span>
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

    cell.appendChild(pill);
    cell.appendChild(tooltip);
    grid.appendChild(cell);
  }

  wrap.appendChild(grid);
  return wrap;
}

/**
 * Renders the ability list clue block for the ABILITY ("Talent") clue mode.
 */
export function createAbilitiesClueEl(abilities: string[]): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "bd-clue-abilities-box";

  const head = document.createElement("div");
  head.className = "bd-clue-section-label";
  head.textContent =
    abilities.length > 1 ? t("clueAbilityPlural") : t("clueAbilitySingular");
  wrap.appendChild(head);

  const list = document.createElement("div");
  list.className = "bd-clue-abilities-list";

  for (const ab of abilities) {
    const label = translateAbility(ab);
    const desc = getAbilityDesc(ab);

    const item = document.createElement("div");
    item.className = "bd-clue-ability-item";
    if (desc) {
      item.title = `${label} — ${desc}`;
    }

    const nameEl = document.createElement("div");
    nameEl.className = "bd-clue-ability-name";
    nameEl.textContent = label;
    item.appendChild(nameEl);

    if (desc) {
      const descEl = document.createElement("div");
      descEl.className = `bd-clue-ability-desc${
        abilities.length > 1 ? " bd-clue-ability-desc-compact" : ""
      }`;
      descEl.textContent = desc;
      item.appendChild(descEl);
    }

    list.appendChild(item);
  }

  wrap.appendChild(list);
  return wrap;
}
