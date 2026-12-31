import React, { useMemo, useState } from "react";
import { Shuffle, Filter, ChevronDown, ChevronUp, Lock, Sparkles } from "lucide-react";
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
  const [filterMode, setFilterMode] = useState<"all" | "edge">("all");
  const [localShuffleSeed, setLocalShuffleSeed] = useState<number>(0);
  const [mobileCollapsed, setMobileCollapsed] = useState<boolean>(false);

  const playerMap = useMemo(() => {
    const m = new Map<string, PlayerPublic>();
    for (const p of players) m.set(p.id, p);
    return m;
  }, [players]);

  const trayPieces = useMemo(() => {
    const list = pieces.filter((p) => p.zone === "tray");
    const filtered = filterMode === "edge" ? list.filter((p) => p.is_edge) : list;
    return [...filtered].sort((a, b) => {
      if (localShuffleSeed === 0) {
        return a.tray_order - b.tray_order;
      }
      const ha = ((a.id + 1) * 2654435761 ^ (localShuffleSeed * 40503)) >>> 0;
      const hb = ((b.id + 1) * 2654435761 ^ (localShuffleSeed * 40503)) >>> 0;
      return ha - hb;
    });
  }, [pieces, filterMode, localShuffleSeed]);

  const totalTray = useMemo(
    () => pieces.filter((p) => p.zone === "tray").length,
    [pieces]
  );
  const totalEdge = useMemo(
    () => pieces.filter((p) => p.zone === "tray" && p.is_edge).length,
    [pieces]
  );

  return (
    <aside
      data-tray-zone="true"
      className={`flex shrink-0 flex-col border-slate-800/90 bg-slate-900/95 backdrop-blur-md transition-colors lg:h-full lg:w-[296px] lg:border-r lg:border-t-0 border-t ${
        trayDropHighlight
          ? "ring-2 ring-inset ring-sky-400 bg-sky-950/30"
          : ""
      }`}
    >
      {/* Tray Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-6 items-center rounded-md bg-emerald-500/15 px-2 text-xs font-bold text-emerald-300">
            Sisi Acak
          </span>
          <span className="text-xs font-medium text-slate-400">
            {totalTray} tersisa
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilterMode("all")}
            className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
              filterMode === "all"
                ? "bg-slate-700 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Semua
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("edge")}
            title="Tampilkan kepingan tepi & sudut saja"
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
              filterMode === "edge"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Filter className="h-3 w-3" />
            Tepi ({totalEdge})
          </button>
          <button
            type="button"
            onClick={() => setLocalShuffleSeed((s) => s + 1)}
            title="Acak ulang tampilan tray lokal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMobileCollapsed((v) => !v)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            title={mobileCollapsed ? "Buka Sisi Acak" : "Perkecil Sisi Acak"}
          >
            {mobileCollapsed ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Helper tip */}
      {!mobileCollapsed && (
        <div className="hidden items-center justify-between bg-slate-950/50 px-3 py-1.5 text-[11px] text-slate-400 lg:flex">
          <span>Seret ke papan atau klik untuk taruh cepat</span>
          <Sparkles className="h-3 w-3 text-emerald-400/70" />
        </div>
      )}

      {/* Piece List: Horizontal strip on Mobile, 2-col grid on Desktop */}
      {!mobileCollapsed && (
        <div className="tray-scroll flex gap-2.5 overflow-x-auto px-3 py-2.5 lg:grid lg:flex-1 lg:grid-cols-2 lg:content-start lg:gap-2.5 lg:overflow-x-hidden lg:overflow-y-auto lg:p-3">
          {trayPieces.length === 0 ? (
            <div className="flex w-full items-center justify-center py-4 text-center text-xs text-slate-500 lg:col-span-2 lg:py-10">
              {totalTray === 0
                ? "Semua kepingan sudah pindah ke papan! 🎉"
                : "Tidak ada kepingan tepi tersisa di tray."}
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
                  className={`group relative flex h-[86px] w-[86px] shrink-0 flex-col items-center justify-center rounded-xl border bg-slate-950/80 p-1.5 transition select-none lg:h-[112px] lg:w-full ${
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

                  {/* Edge badge */}
                  {piece.is_edge && !locker && (
                    <span className="pointer-events-none absolute top-1 left-1 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                      TEPI
                    </span>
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
