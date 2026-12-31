import React, { useMemo, useState } from "react";
import {
  Shuffle,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Lock,
} from "lucide-react";
import type { PieceState, PlayerPublic } from "@mabar-puzzle/core";
import type { SpriteCacheBundle } from "../lib/spriteCache";

interface PieceTrayProps {
  pieces: PieceState[];
  players: PlayerPublic[];
  myPlayerId: string;
  spriteCache: SpriteCacheBundle | null;
  onStartTrayDrag: (
    piece: PieceState,
    pointerEvent: React.PointerEvent<HTMLButtonElement>
  ) => void;
  onSpawnToBoard: (piece: PieceState) => void;
  trayDropHighlight: boolean;
}

export const PieceTray: React.FC<PieceTrayProps> = ({
  pieces,
  players,
  myPlayerId,
  spriteCache,
  onStartTrayDrag,
  onSpawnToBoard,
  trayDropHighlight,
}) => {
  const [localShuffleSeed, setLocalShuffleSeed] = useState<number>(0);
  const [collapsed, setCollapsed] = useState<boolean>(false);

  const playerMap = useMemo(() => {
    const m = new Map<string, PlayerPublic>();
    for (const p of players) m.set(p.id, p);
    return m;
  }, [players]);

  const trayPieces = useMemo(() => {
    const list = pieces.filter((p) => p.zone === "tray");
    return [...list].sort((a, b) => {
      if (localShuffleSeed === 0) {
        return a.tray_order - b.tray_order;
      }
      const ha = ((a.id + 1) * 2654435761 ^ (localShuffleSeed * 40503)) >>> 0;
      const hb = ((b.id + 1) * 2654435761 ^ (localShuffleSeed * 40503)) >>> 0;
      return ha - hb;
    });
  }, [pieces, localShuffleSeed]);

  const totalTray = trayPieces.length;

  return (
    <aside
      data-tray-zone="true"
      className={`safe-bottom flex shrink-0 flex-col border-t border-slate-800/90 bg-slate-900/95 backdrop-blur-md transition-all duration-200 lg:h-full lg:border-t-0 lg:border-r ${
        collapsed ? "lg:w-12" : "lg:w-[232px]"
      } ${
        trayDropHighlight
          ? "ring-2 ring-inset ring-sky-400 bg-sky-950/30"
          : ""
      }`}
    >
      {/* Tray Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-slate-800/80 px-2.5 py-1.5 ${
          collapsed ? "lg:flex-col lg:border-b-0 lg:py-3 lg:px-1" : ""
        }`}
      >
        <div
          className={`flex items-center gap-1.5 min-w-0 ${
            collapsed ? "lg:flex-col" : ""
          }`}
        >
          {!collapsed && (
            <span className="text-xs font-bold text-slate-200">Kepingan</span>
          )}
          <span
            title={`${totalTray} kepingan tersisa`}
            className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-300"
          >
            {totalTray}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!collapsed && (
            <button
              type="button"
              onClick={() => setLocalShuffleSeed((s) => s + 1)}
              title="Acak urutan kepingan"
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>Acak</span>
            </button>
          )}
          {/* Mobile collapse toggle */}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            title={collapsed ? "Buka daftar kepingan" : "Perkecil daftar kepingan"}
          >
            {collapsed ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          {/* Desktop collapse toggle */}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:inline-flex"
            title={collapsed ? "Buka panel kepingan" : "Lipat panel kepingan agar papan lebih luas"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Piece List: Horizontal strip on Mobile, 2-col grid on Desktop */}
      {!collapsed && (
        <div className="tray-scroll flex gap-2 overflow-x-auto px-2.5 py-2 lg:grid lg:flex-1 lg:grid-cols-2 lg:content-start lg:gap-2 lg:overflow-x-hidden lg:overflow-y-auto lg:p-2.5">
          {trayPieces.length === 0 ? (
            <div className="flex w-full items-center justify-center py-4 text-center text-xs text-slate-500 lg:col-span-2 lg:py-10">
              Semua kepingan sudah di papan! 🎉
            </div>
          ) : (
            trayPieces.map((piece) => {
              const sprite = spriteCache?.sprites.get(piece.id);
              const locker = piece.locked_by ? playerMap.get(piece.locked_by) : null;
              const lockedByOther = Boolean(locker && locker.id !== myPlayerId);
              const lockedByMe = Boolean(locker && locker.id === myPlayerId);

              return (
                <button
                  key={piece.id}
                  type="button"
                  disabled={lockedByOther}
                  onPointerDown={(e) => {
                    if (lockedByOther) return;
                    onStartTrayDrag(piece, e);
                  }}
                  onClick={(e) => {
                    // Keyboard accessibility fallback
                    if (e.detail === 0 && !lockedByOther) {
                      onSpawnToBoard(piece);
                    }
                  }}
                  style={
                    locker
                      ? {
                          borderColor: locker.color,
                          boxShadow: `0 0 0 1px ${locker.color}55`,
                        }
                      : undefined
                  }
                  className={`group relative flex h-[76px] w-[76px] shrink-0 flex-col items-center justify-center rounded-xl border bg-slate-950/80 p-1.5 transition select-none lg:h-[96px] lg:w-full ${
                    lockedByOther
                      ? "cursor-not-allowed opacity-55"
                      : lockedByMe
                        ? "cursor-grabbing bg-emerald-950/30"
                        : "cursor-grab border-slate-800 hover:border-emerald-400/60 hover:bg-slate-900 active:scale-95"
                  }`}
                >
                  {sprite?.dataUrl ? (
                    <img
                      src={sprite.dataUrl}
                      alt={`Kepingan ${piece.id + 1}`}
                      draggable={false}
                      style={{
                        transform: piece.rotation
                          ? `rotate(${piece.rotation}deg)`
                          : undefined,
                      }}
                      className="pointer-events-none h-full w-full object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.6)] transition-transform group-hover:scale-105"
                    />
                  ) : (
                    <div className="h-12 w-12 animate-pulse rounded-lg bg-slate-800" />
                  )}

                  {/* Realtime Lock Badge */}
                  {locker && (
                    <span
                      style={{ backgroundColor: locker.color }}
                      className="pointer-events-none absolute right-1 bottom-1 left-1 flex items-center justify-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[10px] font-bold text-slate-950 shadow"
                    >
                      <Lock className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{locker.name}</span>
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
};
