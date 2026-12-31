import React from "react";
import { Trophy, Clock, Flame, Target, RotateCcw, X, Sparkles } from "lucide-react";
import type { RoomSnapshot } from "@mabar-puzzle/core";
import { apiUrl } from "../lib/api";
import { NativeModalDialog } from "./NativeModalDialog";

interface PodiumModalProps {
  room: RoomSnapshot;
  isHost: boolean;
  onClose: () => void;
  onOpenHostModal: () => void;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, "0")}d`;
}

export const PodiumModal: React.FC<PodiumModalProps> = ({
  room,
  isHost,
  onClose,
  onOpenHostModal,
}) => {
  const durationMs = Math.max(
    0,
    (room.completed_at ?? Date.now()) - room.started_at
  );

  return (
    <NativeModalDialog ariaLabelledBy="podium-modal-title" onClose={onClose}>
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-amber-400/30 bg-slate-900 shadow-2xl shadow-black/70">
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup podium"
          className="absolute top-3.5 right-3.5 flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Celebration Header */}
        <div className="bg-gradient-to-b from-amber-500/20 to-transparent px-6 pt-6 pb-4 text-center">
          <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40" aria-hidden="true">
            <Trophy className="h-6 w-6" />
          </div>
          <h1 id="podium-modal-title" className="text-xl font-extrabold text-white sm:text-2xl">
            Puzzle Selesai! 🎉
          </h1>
          <p className="mt-1 flex items-center justify-center gap-3 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              {formatDuration(durationMs)}
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {room.total_pieces} Kepingan
            </span>
          </p>
        </div>

        {/* Completed Preview */}
        <div className="px-6 pb-4">
          <img
            src={apiUrl(room.image_url)}
            alt="Hasil Puzzle"
            className="mx-auto max-h-40 rounded-xl border border-slate-700/80 object-contain shadow-lg"
          />
        </div>

        {/* Podium Leaderboard */}
        <div className="max-h-56 overflow-y-auto px-6 pb-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Podium Kontributor Mabar
          </p>
          <div className="space-y-2">
            {room.podium.map((entry) => (
              <div
                key={entry.player_id}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
                  entry.rank === 1
                    ? "border-amber-400/50 bg-amber-500/10"
                    : "border-slate-800 bg-slate-950/70"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                      entry.rank === 1
                        ? "bg-amber-400 text-slate-950"
                        : entry.rank === 2
                          ? "bg-slate-300 text-slate-950"
                          : entry.rank === 3
                            ? "bg-orange-400 text-slate-950"
                            : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    #{entry.rank}
                  </span>
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: entry.color }}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">
                      {entry.name}
                    </p>
                    <p className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span>{entry.snapped_count} keping</span>
                      <span className="inline-flex items-center gap-0.5 text-amber-300">
                        <Flame className="h-3 w-3" /> {entry.best_streak}x
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-sky-300">
                        <Target className="h-3 w-3" /> {entry.accuracy_pct}%
                      </span>
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-base font-extrabold text-emerald-300">
                    {entry.score}
                  </span>
                  <span className="block text-[10px] text-slate-500">poin</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex gap-2.5 border-t border-slate-800 bg-slate-950/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
          >
            Lihat Papan Utuh
          </button>
          {isHost && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenHostModal();
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:brightness-110"
            >
              <RotateCcw className="h-4 w-4" />
              Main Ronde Baru
            </button>
          )}
        </div>
      </div>
    </NativeModalDialog>
  );
};
