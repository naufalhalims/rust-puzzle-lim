import type {
  HostAction,
  PlayerAction,
  PresetInfo,
  RoomSnapshot,
  SessionIdentity,
} from "@mabar-puzzle/core";

const SESSION_PREFIX = "mabar_puzzle_tab_session_";
const LAST_SESSION_KEY = "mabar_puzzle_tab_last_session";
const SAVED_NAME_KEY = "mabar_puzzle_nickname";

export function getAppBasePath(): string {
  if (typeof window === "undefined") return "";
  let p = window.location.pathname || "/";
  if (p.endsWith("/index.html")) {
    p = p.slice(0, -"/index.html".length);
  }
  if (p.endsWith("/")) {
    p = p.slice(0, -1);
  }
  return p === "/" ? "" : p;
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getAppBasePath();
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (base && clean.startsWith(`${base}/`)) {
    return clean;
  }
  return `${base}${clean}`;
}

export function saveTabSession(identity: SessionIdentity): void {
  try {
    const code = identity.roomCode.toUpperCase();
    sessionStorage.setItem(`${SESSION_PREFIX}${code}`, JSON.stringify(identity));
    sessionStorage.setItem(LAST_SESSION_KEY, JSON.stringify(identity));
    localStorage.setItem(SAVED_NAME_KEY, identity.name);
  } catch {
    // Ignore storage quota / private mode issues
  }
}

export function loadTabSession(roomCode?: string): SessionIdentity | null {
  try {
    const raw = roomCode
      ? sessionStorage.getItem(`${SESSION_PREFIX}${roomCode.toUpperCase()}`)
      : sessionStorage.getItem(LAST_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SessionIdentity;
  } catch {
    return null;
  }
}

export function clearTabSession(roomCode?: string): void {
  try {
    if (roomCode) {
      sessionStorage.removeItem(`${SESSION_PREFIX}${roomCode.toUpperCase()}`);
    }
    sessionStorage.removeItem(LAST_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function loadSavedNickname(): string {
  try {
    return localStorage.getItem(SAVED_NAME_KEY) || "";
  } catch {
    return "";
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof json.error === "string"
        ? json.error
        : `Permintaan gagal (${res.status})`;
    throw new Error(msg);
  }
  return json as T;
}

export async function fetchPresets(): Promise<PresetInfo[]> {
  const res = await fetch(apiUrl("/api/presets"));
  const data = await parseJsonOrThrow<{ ok: boolean; presets: PresetInfo[] }>(res);
  return data.presets;
}

export interface CreateRoomPayload {
  name: string;
  cols: number;
  rows: number;
  allowRotation: boolean;
  ghostPreviewAllowed: boolean;
  presetId?: string;
  file?: File | null;
}

export interface RoomJoinResult {
  ok: boolean;
  room_code: string;
  player_id: string;
  token: string;
  reconnected?: boolean;
  state: RoomSnapshot;
}

export async function createRoom(payload: CreateRoomPayload): Promise<RoomJoinResult> {
  const form = new FormData();
  form.append("name", payload.name);
  form.append("cols", String(payload.cols));
  form.append("rows", String(payload.rows));
  form.append("allow_rotation", String(payload.allowRotation));
  form.append("ghost_preview_allowed", String(payload.ghostPreviewAllowed));
  if (payload.file) {
    form.append("image", payload.file);
  } else if (payload.presetId) {
    form.append("preset_id", payload.presetId);
  }

  const res = await fetch(apiUrl("/api/rooms"), {
    method: "POST",
    body: form,
  });
  return parseJsonOrThrow<RoomJoinResult>(res);
}

export async function joinRoom(
  code: string,
  name: string,
  token?: string
): Promise<RoomJoinResult> {
  const res = await fetch(
    apiUrl(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/join`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, token }),
    }
  );
  return parseJsonOrThrow<RoomJoinResult>(res);
}

export async function fetchRoomState(code: string): Promise<RoomSnapshot> {
  const res = await fetch(
    apiUrl(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/state`),
    {
      cache: "no-store",
    }
  );
  const data = await parseJsonOrThrow<{ ok: boolean; state: RoomSnapshot }>(res);
  return data.state;
}

export async function sendPlayerAction(
  code: string,
  token: string,
  action: PlayerAction
): Promise<Record<string, unknown>> {
  const res = await fetch(
    apiUrl(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/action`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, action }),
    }
  );
  return parseJsonOrThrow<Record<string, unknown>>(res);
}

export async function sendHostAction(
  code: string,
  token: string,
  action: HostAction
): Promise<Record<string, unknown>> {
  const res = await fetch(
    apiUrl(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/host`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, action }),
    }
  );
  return parseJsonOrThrow<Record<string, unknown>>(res);
}

export async function hostUploadNewPuzzle(
  code: string,
  token: string,
  file: File,
  cols: number,
  rows: number,
  allowRotation: boolean
): Promise<{ ok: boolean; state: RoomSnapshot }> {
  const form = new FormData();
  form.append("token", token);
  form.append("cols", String(cols));
  form.append("rows", String(rows));
  form.append("allow_rotation", String(allowRotation));
  form.append("image", file);

  const res = await fetch(
    apiUrl(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/host/upload`),
    {
      method: "POST",
      body: form,
    }
  );
  return parseJsonOrThrow<{ ok: boolean; state: RoomSnapshot }>(res);
}
