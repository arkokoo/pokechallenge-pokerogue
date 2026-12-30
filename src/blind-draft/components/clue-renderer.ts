import { getAbilityDesc, getMoveMeta, t, translateAbility } from "../i18n";
import { createColoredEggCanvas } from "./egg-renderer";
import { renderMoveCategoryIconHtml } from "./type-badges";

/**
 * Renders the generic Substitute mystery chamber (never leaks Pokémon shape)
 * framed as a crisp pixel Pokédex scanner pad with corner brackets & hover scan beam.
 */
export function createMysterySubstituteEl(size: "default" | "compact" = "default"): HTMLElement {
  const box = document.createElement("div");
  box.className = `bd-silhouette-box bd-who-is-that-box${
    size === "compact" ? " bd-chamber-compact" : ""
  }`;

  const corners = document.createElement("span");
  corners.className = "bd-chamber-corners";
  corners.setAttribute("aria-hidden", "true");
  box.appendChild(corners);

  const shadow = document.createElement("span");
  shadow.className = "bd-chamber-shadow";
  shadow.setAttribute("aria-hidden", "true");
  box.appendChild(shadow);

  const img = document.createElement("img");
  img.src = "./images/pokemon/sub.png";
  img.alt = "Pokemon";
  const px = size === "compact" ? 64 : 74;
  img.width = px;
  img.height = px;
  img.className = "bd-pixel-img bd-sub-silhouette";
  box.appendChild(img);

  return box;
}

/**
 * Renders the modernized 3-color Egg Incubator chamber + proportional tri-color palette bar.
 */
export function createEggClueEl(colors: string[], scale = 4): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "bd-egg-clue-wrap";

  const c1 = colors[0] || "#f5d76e";
  const c2 = colors[1] || c1;
  const c3 = colors[2] || c2;

  const chamber = document.createElement("div");
  chamber.className = `bd-egg-chamber${scale <= 2 ? " bd-chamber-compact" : ""}`;
  chamber.style.setProperty("--bd-egg-c1", c1);
  chamber.style.setProperty("--bd-egg-c2", c2);
  chamber.style.setProperty("--bd-egg-c3", c3);

  const glow = document.createElement("span");
  glow.className = "bd-egg-chamber-glow";
  glow.setAttribute("aria-hidden", "true");
  chamber.appendChild(glow);

  const corners = document.createElement("span");
  corners.className = "bd-chamber-corners";
  corners.setAttribute("aria-hidden", "true");
  chamber.appendChild(corners);

  const shadow = document.createElement("span");
  shadow.className = "bd-chamber-shadow bd-chamber-shadow-egg";
  shadow.setAttribute("aria-hidden", "true");
  chamber.appendChild(shadow);

  chamber.appendChild(createColoredEggCanvas(colors, scale));
  wrap.appendChild(chamber);

  const uniqueColors = colors.filter(Boolean).slice(0, 3);
  if (uniqueColors.length > 0) {
    const bar = document.createElement("div");
    bar.className = "bd-egg-palette-bar";
    const weights =
      uniqueColors.length === 3
        ? [52, 28, 20]
        : uniqueColors.length === 2
          ? [60, 40]
          : [100];

    uniqueColors.forEach((hex, idx) => {
      const seg = document.createElement("span");
      seg.className = "bd-egg-palette-seg";
      seg.style.flexGrow = String(weights[idx] ?? 20);
      seg.style.backgroundColor = hex;
      bar.appendChild(seg);
    });
    wrap.appendChild(bar);
  }

  return wrap;
}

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
    pill.style.setProperty("--bd-move-col", meta.typeColor);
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
