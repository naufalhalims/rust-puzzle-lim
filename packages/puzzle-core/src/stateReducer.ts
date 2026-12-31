import type {
  ActivityToast,
  BoardPing,
  FloatingEmote,
  PieceZone,
  PlayerPublic,
  PodiumEntry,
  RoomSnapshot,
} from "./types";

export interface ApplyEventResult {
  state: RoomSnapshot;
  needsResync: boolean;
  toast?: ActivityToast;
  ping?: BoardPing;
  emote?: FloatingEmote;
  snappedPieceId?: number;
  snappedByPlayerId?: string;
  completedNow?: boolean;
  kickedPlayerId?: string;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Pure monotonic-version reducer for SSE events (pattern adapted from ArahCPNS Mabar).
 */
export function applyRoomEvent(
  current: RoomSnapshot | null,
  eventName: string,
  version: number,
  data: Record<string, unknown>
): ApplyEventResult | null {
  if (eventName === "snapshot" || eventName === "room_reset") {
    const incoming = data.state as RoomSnapshot | undefined;
    if (!incoming) return null;
    if (current && incoming.version < current.version && eventName === "snapshot") {
      return { state: current, needsResync: false };
    }
    return {
      state: incoming,
      needsResync: false,
      toast:
        eventName === "room_reset"
          ? {
              id: makeId("toast"),
              text: "Host memulai puzzle baru!",
              color: "#38bdf8",
              createdAt: Date.now(),
            }
          : undefined,
    };
  }

  if (!current) return null;

  // Monotonic version guard: ignore stale/out-of-order events
  if (version <= current.version) {
    return { state: current, needsResync: false };
  }

  const hasGap = version > current.version + 1;
  const base: RoomSnapshot = { ...current, version };

  switch (eventName) {
    case "piece_locked": {
      const pieceId = Number(data.piece_id);
      const playerId = String(data.player_id);
      const lockExpiresAt = Number(data.lock_expires_at || 0);
      const pieces = base.pieces.map((p) =>
        p.id === pieceId
          ? { ...p, locked_by: playerId, lock_expires_at: lockExpiresAt }
          : p
      );
      return { state: { ...base, pieces }, needsResync: hasGap };
    }

    case "piece_moved": {
      const pieceId = Number(data.piece_id);
      const playerId = String(data.player_id);
      const x = Number(data.x);
      const y = Number(data.y);
      const zone = data.zone as PieceZone;
      const rotation = (Number(data.rotation ?? 0) % 360) as 0 | 90 | 180 | 270;
      const lockExpiresAt = data.lock_expires_at ? Number(data.lock_expires_at) : null;
      const pieces = base.pieces.map((p) =>
        p.id === pieceId
          ? {
              ...p,
              x,
              y,
              zone,
              rotation,
              locked_by: playerId,
              lock_expires_at: lockExpiresAt,
            }
          : p
      );
      return { state: { ...base, pieces }, needsResync: hasGap };
    }

    case "piece_placed": {
      const pieceId = Number(data.piece_id);
      const x = Number(data.x);
      const y = Number(data.y);
      const zone = data.zone as PieceZone;
      const rotation = (Number(data.rotation ?? 0) % 360) as 0 | 90 | 180 | 270;
      const pieces = base.pieces.map((p) =>
        p.id === pieceId
          ? {
              ...p,
              x,
              y,
              zone,
              rotation,
              locked_by: null,
              lock_expires_at: null,
            }
          : p
      );
      return { state: { ...base, pieces }, needsResync: hasGap };
    }

    case "piece_snapped": {
      const pieceId = Number(data.piece_id);
      const playerId = String(data.player_id);
      const playerName = String(data.player_name || "Pemain");
      const playerColor = String(data.player_color || "#10b981");
      const x = Number(data.x);
      const y = Number(data.y);
      const playerScore = Number(data.player_score ?? 0);
      const playerStreak = Number(data.player_streak ?? 0);
      const playerBestStreak = Number(data.player_best_streak ?? playerStreak);
      const playerSnappedCount = Number(data.player_snapped_count ?? 0);
      const playerAttempts = Number(data.player_attempts ?? playerSnappedCount);
      const snappedPieces = Number(data.snapped_pieces ?? base.snapped_pieces + 1);

      const pieces = base.pieces.map((p) =>
        p.id === pieceId
          ? {
              ...p,
              zone: "snapped" as const,
              x,
              y,
              rotation: 0 as const,
              locked_by: null,
              lock_expires_at: null,
              snapped_by: playerId,
              snapped_at: Date.now(),
            }
          : p
      );

      const players = base.players.map((pl) =>
        pl.id === playerId
          ? {
              ...pl,
              score: playerScore,
              streak: playerStreak,
              best_streak: playerBestStreak,
              snapped_count: playerSnappedCount,
              attempts: playerAttempts,
            }
          : pl
      );

      const streakLabel = playerStreak >= 3 ? ` (🔥 ${playerStreak}x streak!)` : "";
      return {
        state: {
          ...base,
          pieces,
          players,
          snapped_pieces: snappedPieces,
        },
        needsResync: hasGap,
        snappedPieceId: pieceId,
        snappedByPlayerId: playerId,
        toast: {
          id: makeId("toast"),
          text: `${playerName} memasang kepingan #${pieceId + 1}${streakLabel}`,
          color: playerColor,
          createdAt: Date.now(),
        },
      };
    }

    case "piece_released": {
      const ids = new Set<number>((data.piece_ids as number[]) || []);
      const pieces = base.pieces.map((p) =>
        ids.has(p.id) ? { ...p, locked_by: null, lock_expires_at: null } : p
      );
      return { state: { ...base, pieces }, needsResync: hasGap };
    }

    case "player_presence": {
      const kind = String(data.kind || "");
      const playerName = String(data.player_name || "Pemain");
      const playerId = String(data.player_id || "");
      const hostId = String(data.host_id || base.host_id);
      const players = (data.players as PlayerPublic[]) || base.players;

      let text: string | null = null;
      if (kind === "joined") text = `${playerName} bergabung ke room`;
      else if (kind === "reconnected") text = `${playerName} terhubung kembali`;
      else if (kind === "disconnected") text = `${playerName} terputus sementara`;
      else if (kind === "left") text = `${playerName} keluar dari room`;
      else if (kind === "kicked") text = `${playerName} dikeluarkan oleh host`;
      else if (kind === "host_transferred")
        text = `Host otomatis berpindah ke ${players.find((p) => p.id === hostId)?.name || "pemain lain"}`;

      return {
        state: { ...base, host_id: hostId, players },
        needsResync: hasGap,
        kickedPlayerId: kind === "kicked" ? playerId : undefined,
        toast: text
          ? {
              id: makeId("toast"),
              text,
              color: "#94a3b8",
              createdAt: Date.now(),
            }
          : undefined,
      };
    }

    case "social_event": {
      const kind = String(data.kind || "");
      const playerId = String(data.player_id || "");
      const playerName = String(data.player_name || "Pemain");
      const color = String(data.player_color || "#38bdf8");

      if (kind === "ping") {
        return {
          state: base,
          needsResync: hasGap,
          ping: {
            id: makeId("ping"),
            playerId,
            playerName,
            color,
            x: Number(data.x ?? 0),
            y: Number(data.y ?? 0),
            createdAt: Date.now(),
          },
        };
      }
      if (kind === "emote") {
        return {
          state: base,
          needsResync: hasGap,
          emote: {
            id: makeId("emote"),
            playerId,
            playerName,
            color,
            emoji: String(data.emoji || "🔥"),
            createdAt: Date.now(),
          },
        };
      }
      return { state: base, needsResync: hasGap };
    }

    case "puzzle_completed": {
      const completedAt = Number(data.completed_at ?? Date.now());
      const podium = (data.podium as PodiumEntry[]) || base.podium;
      return {
        state: {
          ...base,
          phase: "completed",
          completed_at: completedAt,
          podium,
        },
        needsResync: hasGap,
        completedNow: true,
        toast: {
          id: makeId("toast"),
          text: "🎉 Puzzle selesai! Semua kepingan berhasil terpasang!",
          color: "#f59e0b",
          createdAt: Date.now(),
        },
      };
    }

    default:
      return { state: base, needsResync: hasGap };
  }
}
