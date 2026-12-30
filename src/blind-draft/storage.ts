/**
 * Per-account persistence cache (backed by SQLite on the API server).
 * Nothing user-specific is persisted in localStorage (only language remains in localStorage).
 */

import type { DayProgress, MedalTier, RoundRevealResponse } from "./types";
import {
  syncBeginAttempt,
  syncDeleteDraft,
  syncRecordResult,
  syncSaveDraft,
} from "./api-client";

type ProgressMap = Record<string, DayProgress>;

export interface SavedDraftRun {
  date: string;
  roundIndex: number;
  selectedSlots: number[];
  roundReveals: (RoundRevealResponse | null)[];
  draftCompleted: boolean;
  selectedKitIds: string[];
  teamOrder: number[];
}

type DraftMap = Record<string, SavedDraftRun>;

let activeAccountId: string | null = null;
let progressCache: ProgressMap = {};
let draftsCache: DraftMap = {};

export function hydrateAccountStorage(
  userId: string | null,
  progress: Record<string, DayProgress>,
  drafts: Record<string, unknown>
): void {
  activeAccountId = userId;
  progressCache = { ...progress };
  draftsCache = {};
  for (const [date, val] of Object.entries(drafts || {})) {
    if (val && typeof val === "object") {
      draftsCache[date] = val as SavedDraftRun;
    }
  }
}

export function clearAccountStorageCache(): void {
  progressCache = {};
  draftsCache = {};
}

export function getSavedDraftRun(date: string): SavedDraftRun | null {
  return draftsCache[date] ?? null;
}

export function saveDraftRun(run: SavedDraftRun): void {
  draftsCache[run.date] = run;
  if (activeAccountId) {
    void syncSaveDraft(run.date, run).catch(() => {});
  }
}

export function clearSavedDraftRun(date: string): void {
  delete draftsCache[date];
  if (activeAccountId) {
    void syncDeleteDraft(date).catch(() => {});
  }
}

export function getDayProgress(date: string): DayProgress {
  return progressCache[date] ?? { attempts: 0, won: false, wonOnDayJ: false };
}

export function getAllProgress(): ProgressMap {
  return { ...progressCache };
}

export function getMedalTier(progress: DayProgress): MedalTier {
  if (!progress.won) return "EMPTY";
  if (progress.attempts === 1 && progress.wonOnDayJ) return "MASTER_BALL";
  if (progress.attempts === 1 && !progress.wonOnDayJ) return "HYPER_BALL";
  return "POKE_BALL";
}

/**
 * Counts a battle attempt as soon as the battle starts and persists it to the user's account.
 */
export function beginBattleAttempt(date: string): void {
  const prev = progressCache[date] ?? { attempts: 0, won: false, wonOnDayJ: false };
  if (prev.won) return;

  progressCache[date] = {
    attempts: prev.attempts + 1,
    won: false,
    wonOnDayJ: false,
  };
  if (activeAccountId) {
    void syncBeginAttempt(date)
      .then((serverProg) => {
        if (serverProg) progressCache[date] = serverProg;
      })
      .catch(() => {});
  }
}

/**
 * Records the battle outcome for a given challenge date on the user's account.
 */
export function recordBattleResult(
  date: string,
  won: boolean,
  todayParis: string
): { progress: DayProgress; medal: MedalTier } {
  const prev = progressCache[date] ?? { attempts: 0, won: false, wonOnDayJ: false };

  if (prev.won) {
    return { progress: prev, medal: getMedalTier(prev) };
  }

  const attempts = Math.max(1, prev.attempts);
  const next: DayProgress = {
    attempts,
    won,
    wonOnDayJ: won ? date === todayParis : false,
  };
  progressCache[date] = next;

  if (activeAccountId) {
    void syncRecordResult(date, won)
      .then((serverProg) => {
        if (serverProg) progressCache[date] = serverProg;
      })
      .catch(() => {});
  }
  return { progress: next, medal: getMedalTier(next) };
}
