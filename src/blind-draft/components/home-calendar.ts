import type { CalendarResponse } from "../types";
import { getAllProgress, getMedalTier } from "../storage";
import { formatShortDate, t } from "../i18n";
import { createPokeballIcon } from "./pokeball-icon";

export function renderHomeCalendarScreen(
  container: HTMLElement,
  calendar: CalendarResponse,
  onSelectDate: (date: string) => void
): void {
  container.innerHTML = "";
  const allProgress = getAllProgress();

  const todayEntry =
    calendar.days.find((d) => d.date === calendar.today) ??
    calendar.days[calendar.days.length - 1];

  const todayProgress = allProgress[todayEntry.date] ?? {
    attempts: 0,
    won: false,
    wonOnDayJ: false,
  };
  const todayMedal = getMedalTier(todayProgress);

  const hero = document.createElement("section");
  hero.className = "bd-hero";

  const heroLeft = document.createElement("div");
  heroLeft.innerHTML = `
    <h2>${t("heroTitle")} — ${formatShortDate(todayEntry.date)}</h2>
    <p>${t("heroDesc")}</p>
  `;

  const ctaWrap = document.createElement("div");
  ctaWrap.style.display = "flex";
  ctaWrap.style.alignItems = "center";
  ctaWrap.style.gap = "14px";

  ctaWrap.appendChild(createPokeballIcon(todayMedal, 36));

  const playTodayBtn = document.createElement("button");
  playTodayBtn.className = "bd-btn bd-btn-primary bd-btn-lg";
  playTodayBtn.textContent = todayProgress.won
    ? t("replayTodayBtn")
    : t("dailyChallengeBtn");
  playTodayBtn.addEventListener("click", () => onSelectDate(todayEntry.date));
  ctaWrap.appendChild(playTodayBtn);

  hero.appendChild(heroLeft);
  hero.appendChild(ctaWrap);
  container.appendChild(hero);

  const calSection = document.createElement("section");
  calSection.className = "bd-calendar-section";

  const calHeader = document.createElement("div");
  calHeader.className = "bd-calendar-header";
  const wonCount = calendar.days.filter((d) => allProgress[d.date]?.won).length;
  calHeader.innerHTML = `
    <h3>${t("calendarTitle")}</h3>
    <span class="bd-calendar-counter">${t("clearedSummary", { won: wonCount, total: calendar.days.length })}</span>
  `;
  calSection.appendChild(calHeader);

  const grid = document.createElement("div");
  grid.className = "bd-calendar-grid";

  for (const day of calendar.days) {
    const progress = allProgress[day.date] ?? { attempts: 0, won: false, wonOnDayJ: false };
    const tier = getMedalTier(progress);
    const isToday = day.date === calendar.today;

    const card = document.createElement("button");
    card.type = "button";
    card.className = `bd-day-card${isToday ? " bd-day-today" : ""}`;
    card.addEventListener("click", () => onSelectDate(day.date));

    if (isToday) {
      const pill = document.createElement("span");
      pill.className = "bd-today-pill";
      pill.textContent = t("todayPill");
      card.appendChild(pill);
    }

    const dateEl = document.createElement("div");
    dateEl.className = "bd-day-date";
    dateEl.textContent = formatShortDate(day.date);
    card.appendChild(dateEl);

    card.appendChild(createPokeballIcon(tier, 36));
    grid.appendChild(card);
  }

  calSection.appendChild(grid);
  container.appendChild(calSection);
}
