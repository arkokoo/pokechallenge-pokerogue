import { REALTIME_WS_URL } from "./api-client";
import type { DraftRevealResponse, DuelLobbyRoom, DuelRoomState } from "./types";

export type RealtimeDuelEvent =
  | { type: "duel:lobby_list"; rooms: DuelLobbyRoom[] }
  | { type: "duel:state"; room: DuelRoomState }
  | { type: "duel:battle_start"; code: string; reveal: DraftRevealResponse }
  | { type: "duel:left" }
  | { type: "duel:closed"; reason: string }
  | { type: "duel:error"; error: string };

let ws: WebSocket | null = null;
let reconnectTimer: number | null = null;
let onlineCount = 1;
let latestLobbyRooms: DuelLobbyRoom[] = [];
let latestDuelRoom: DuelRoomState | null = null;

const presenceListeners = new Set<(count: number) => void>();
const duelListeners = new Set<(ev: RealtimeDuelEvent) => void>();

export function getOnlineCount(): number {
  return onlineCount;
}

export function getLatestLobbyRooms(): DuelLobbyRoom[] {
  return latestLobbyRooms;
}

export function getLatestDuelRoom(): DuelRoomState | null {
  return latestDuelRoom;
}

export function clearLatestDuelRoom(): void {
  latestDuelRoom = null;
}

export function onPresenceChange(cb: (count: number) => void): () => void {
  presenceListeners.add(cb);
  cb(onlineCount);
  return () => presenceListeners.delete(cb);
}

export function onDuelEvent(cb: (ev: RealtimeDuelEvent) => void): () => void {
  duelListeners.add(cb);
  return () => duelListeners.delete(cb);
}

function connect(): void {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    const socket = new WebSocket(REALTIME_WS_URL);
    ws = socket;

    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "duel:list" }));
    });

    socket.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg?.type === "presence" && typeof msg.onlineCount === "number") {
          onlineCount = Math.max(1, msg.onlineCount);
          for (const cb of presenceListeners) cb(onlineCount);
          return;
        }
        if (msg?.type === "duel:lobby_list" && Array.isArray(msg.rooms)) {
          latestLobbyRooms = msg.rooms;
        } else if (msg?.type === "duel:state" && msg.room) {
          latestDuelRoom = msg.room;
        } else if (msg?.type === "duel:left" || msg?.type === "duel:closed") {
          latestDuelRoom = null;
        }
        if (typeof msg?.type === "string" && msg.type.startsWith("duel:")) {
          for (const cb of duelListeners) cb(msg as RealtimeDuelEvent);
        }
      } catch {
        // ignore malformed packets
      }
    });

    socket.addEventListener("close", () => {
      if (ws === socket) ws = null;
      if (reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 1800);
      }
    });

    socket.addEventListener("error", () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
    });
  } catch {
    // retry on next tick
  }
}

export function initRealtimeClient(): void {
  connect();
}

export function sendRealtime(msg: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    connect();
    window.setTimeout(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    }, 350);
    return;
  }
  ws.send(JSON.stringify(msg));
}

/**
 * Re-opens the WebSocket so the server picks up updated session cookies after login/logout.
 */
export function reconnectRealtimeAfterAuth(): void {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    const old = ws;
    ws = null;
    try {
      old.close();
    } catch {
      // ignore
    }
  }
  connect();
}
