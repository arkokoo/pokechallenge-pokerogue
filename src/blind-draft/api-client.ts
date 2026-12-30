import type {
  AuthMeResponse,
  AuthProvider,
  AuthProvidersResponse,
  AvatarOption,
  CalendarResponse,
  DayProgress,
  DraftRevealResponse,
  MaskedChallengeResponse,
  RoundRevealResponse,
  TranslationsBundle,
  UserProfile,
} from "./types";

const rawEnvApi = (import.meta.env.VITE_API_URL || "").trim();
export const API_BASE_URL = rawEnvApi ? rawEnvApi.replace(/\/+$/, "") : "";

const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
const rawEnvShowdown = (import.meta.env.VITE_SHOWDOWN_WS_URL || "").trim();
export const SHOWDOWN_WS_URL =
  rawEnvShowdown || `${wsProto}//${window.location.host}/showdown/websocket`;

export const REALTIME_WS_URL = `${wsProto}//${window.location.host}/api/ws`;

export function apiAssetUrl(relativePath: string): string {
  if (relativePath.startsWith("http://") || relativePath.startsWith("https://")) {
    return relativePath;
  }
  return `${API_BASE_URL}${relativePath.startsWith("/") ? "" : "/"}${relativePath}`;
}

export async function fetchTranslations(): Promise<TranslationsBundle> {
  const res = await fetch(`${API_BASE_URL}/api/translations?v=6`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    return { moves: {}, abilities: {}, natures: {}, items: {}, types: {} };
  }
  return (await res.json()) as TranslationsBundle;
}

export async function fetchAuthProviders(): Promise<AuthProvidersResponse> {
  const res = await fetch(`${API_BASE_URL}/api/auth/providers`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    return { discordConfigured: false, googleConfigured: false, allowDevAuth: true };
  }
  return (await res.json()) as AuthProvidersResponse;
}

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    return { user: null, progress: {}, drafts: {} };
  }
  return (await res.json()) as AuthMeResponse;
}

export async function fetchAvatars(): Promise<AvatarOption[]> {
  const res = await fetch(`${API_BASE_URL}/api/auth/avatars`, {
    credentials: "include",
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { avatars: AvatarOption[] };
  return data.avatars ?? [];
}

export async function devLogin(
  provider: AuthProvider,
  handle: string
): Promise<AuthMeResponse> {
  const res = await fetch(`${API_BASE_URL}/api/auth/dev-login`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, handle }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Login error (${res.status})`);
  }
  return body as AuthMeResponse;
}

export async function updateUserProfile(patch: {
  username?: string;
  avatarId?: string;
  audioMuted?: boolean;
}): Promise<UserProfile> {
  const res = await fetch(`${API_BASE_URL}/api/auth/profile`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Profile update failed (${res.status})`);
  }
  return (body as { user: UserProfile }).user;
}

export async function logoutAccount(): Promise<void> {
  await fetch(`${API_BASE_URL}/api/auth/logout`, {
    method: "POST",
    credentials: "include",
  });
}

export async function clearAccountData(): Promise<void> {
  await fetch(`${API_BASE_URL}/api/auth/data`, {
    method: "DELETE",
    credentials: "include",
  });
}

export async function syncSaveDraft(date: string, state: unknown): Promise<void> {
  await fetch(`${API_BASE_URL}/api/account/drafts/${encodeURIComponent(date)}`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state),
  });
}

export async function syncDeleteDraft(date: string): Promise<void> {
  await fetch(`${API_BASE_URL}/api/account/drafts/${encodeURIComponent(date)}`, {
    method: "DELETE",
    credentials: "include",
  });
}

export async function syncBeginAttempt(date: string): Promise<DayProgress | null> {
  const res = await fetch(
    `${API_BASE_URL}/api/account/progress/${encodeURIComponent(date)}/attempt`,
    {
      method: "POST",
      credentials: "include",
    }
  );
  if (!res.ok) return null;
  const body = (await res.json()) as { progress: DayProgress };
  return body.progress;
}

export async function syncRecordResult(
  date: string,
  won: boolean
): Promise<DayProgress | null> {
  const res = await fetch(
    `${API_BASE_URL}/api/account/progress/${encodeURIComponent(date)}/result`,
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ won }),
    }
  );
  if (!res.ok) return null;
  const body = (await res.json()) as { progress: DayProgress };
  return body.progress;
}

export async function fetchCalendar(): Promise<CalendarResponse> {
  const res = await fetch(`${API_BASE_URL}/api/challenges/calendar`, {
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Calendar error (${res.status})`);
  }
  return (await res.json()) as CalendarResponse;
}

export async function fetchChallenge(date: string): Promise<MaskedChallengeResponse> {
  const res = await fetch(`${API_BASE_URL}/api/challenges/${encodeURIComponent(date)}`, {
    credentials: "include",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Challenge error (${res.status})`);
  }
  return (await res.json()) as MaskedChallengeResponse;
}

export async function revealRound(
  date: string,
  roundIndex: number,
  chosenSlotIndex: number
): Promise<RoundRevealResponse> {
  const res = await fetch(
    `${API_BASE_URL}/api/challenges/${encodeURIComponent(date)}/reveal-round`,
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roundIndex, chosenSlotIndex }),
    }
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Reveal error (${res.status})`);
  }
  return (await res.json()) as RoundRevealResponse;
}

export async function submitDraft(
  date: string,
  selectedSlots: number[],
  selectedKitIds?: string[]
): Promise<DraftRevealResponse> {
  const res = await fetch(`${API_BASE_URL}/api/challenges/${encodeURIComponent(date)}/draft`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ selectedSlots, selectedKitIds }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Draft error (${res.status})`);
  }
  return (await res.json()) as DraftRevealResponse;
}
