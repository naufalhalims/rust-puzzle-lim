export type PieceZone = "tray" | "board" | "snapped";

export interface PieceEdges {
  top: -1 | 0 | 1;
  right: -1 | 0 | 1;
  bottom: -1 | 0 | 1;
  left: -1 | 0 | 1;
}

export interface PieceState {
  id: number;
  row: number;
  col: number;
  edges: PieceEdges;
  is_edge: boolean;
  zone: PieceZone;
  tray_order: number;
  x: number;
  y: number;
  rotation: 0 | 90 | 180 | 270;
  locked_by: string | null;
  lock_expires_at: number | null;
  snapped_by: string | null;
  snapped_at: number | null;
}

export interface PlayerPublic {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  score: number;
  snapped_count: number;
  streak: number;
  best_streak: number;
  attempts: number;
  joined_at: number;
}

export type RoomPhase = "playing" | "completed";

export interface RoomSettings {
  cols: number;
  rows: number;
  allow_rotation: boolean;
  ghost_preview_allowed: boolean;
  preset_id: string | null;
}

export interface PodiumEntry {
  rank: number;
  player_id: string;
  name: string;
  color: string;
  score: number;
  snapped_count: number;
  best_streak: number;
  accuracy_pct: number;
}

export interface RoomSnapshot {
  code: string;
  version: number;
  phase: RoomPhase;
  host_id: string;
  image_url: string;
  image_rev: number;
  image_width: number;
  image_height: number;
  board_width: number;
  board_height: number;
  piece_width: number;
  piece_height: number;
  settings: RoomSettings;
  players: PlayerPublic[];
  pieces: PieceState[];
  started_at: number;
  completed_at: number | null;
  total_pieces: number;
  snapped_pieces: number;
  podium: PodiumEntry[];
  server_time: number;
}

export interface PresetInfo {
  id: string;
  title: string;
  subtitle: string;
  preview_url: string;
}

export interface SessionIdentity {
  roomCode: string;
  playerId: string;
  token: string;
  name: string;
}

export interface BoardPing {
  id: string;
  playerId: string;
  playerName: string;
  color: string;
  x: number;
  y: number;
  createdAt: number;
}

export interface FloatingEmote {
  id: string;
  playerId: string;
  playerName: string;
  color: string;
  emoji: string;
  createdAt: number;
}

export interface ActivityToast {
  id: string;
  text: string;
  color?: string;
  createdAt: number;
}

export type PlayerAction =
  | { type: "grab"; piece_id: number }
  | {
      type: "move";
      piece_id: number;
      x: number;
      y: number;
      zone: PieceZone;
      rotation?: number;
    }
  | {
      type: "drop";
      piece_id: number;
      x: number;
      y: number;
      zone: PieceZone;
      rotation?: number;
    }
  | { type: "rotate"; piece_id: number; rotation: number }
  | { type: "release"; piece_id: number }
  | { type: "ping"; x: number; y: number }
  | { type: "emote"; emoji: string }
  | { type: "leave" };

export type HostAction =
  | { type: "kick"; target_id: string }
  | {
      type: "restart";
      cols?: number;
      rows?: number;
      allow_rotation?: boolean;
      ghost_preview_allowed?: boolean;
      preset_id?: string;
    }
  | { type: "update_settings"; ghost_preview_allowed?: boolean };
