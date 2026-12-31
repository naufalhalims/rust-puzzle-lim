import React, { useEffect, useState } from "react";
import { X, Upload, RotateCcw, UserX } from "lucide-react";
import type { PresetInfo, RoomSnapshot } from "@mabar-puzzle/core";
import {
  apiUrl,
  fetchPresets,
  hostUploadNewPuzzle,
  sendHostAction,
} from "../lib/api";
import { NativeModalDialog } from "./NativeModalDialog";

interface HostModalProps {
  room: RoomSnapshot;
  token: string;
  onClose: () => void;
}

const GRID_CHOICES = [
  { label: "3×3 (9)", cols: 3, rows: 3 },
  { label: "4×3 (12)", cols: 4, rows: 3 },
  { label: "6×4 (24)", cols: 6, rows: 4 },
  { label: "8×6 (48)", cols: 8, rows: 6 },
  { label: "10×8 (80)", cols: 10, rows: 8 },
  { label: "12×10 (120)", cols: 12, rows: 10 },
];

export const HostModal: React.FC<HostModalProps> = ({ room, token, onClose }) => {
  const [cols, setCols] = useState(room.settings.cols);
  const [rows, setRows] = useState(room.settings.rows);
  const [allowRotation, setAllowRotation] = useState(room.settings.allow_rotation);
  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [selectedPreset, setSelectedPreset] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchPresets().then(setPresets).catch(() => {});
  }, []);

  const handleRestart = async () => {
    setBusy(true);
    setError(null);
    try {
      if (file) {
        await hostUploadNewPuzzle(room.code, token, file, cols, rows, allowRotation);
      } else {
        await sendHostAction(room.code, token, {
          type: "restart",
          cols,
          rows,
          allow_rotation: allowRotation,
          preset_id: selectedPreset || undefined,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui puzzle.");
    } finally {
      setBusy(false);
    }
  };

  const handleKick = async (targetId: string) => {
    try {
      await sendHostAction(room.code, token, { type: "kick", target_id: targetId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengeluarkan pemain.");
    }
  };

  const otherPlayers = room.players.filter((p) => p.id !== room.host_id);

  return (
    <NativeModalDialog ariaLabelledBy="host-modal-title" onClose={onClose}>
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <h1 id="host-modal-title" className="text-base font-bold text-white">Pengaturan Host</h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan host"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[75dvh] space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Grid selection */}
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ukuran Grid Ronde Baru
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {GRID_CHOICES.map((g) => {
                const active = cols === g.cols && rows === g.rows;
                return (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() => {
                      setCols(g.cols);
                      setRows(g.rows);
                    }}
                    className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                        : "border-slate-800 bg-slate-950 text-slate-400 hover:text-white"
                    }`}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200">
            <span>Mode Rotasi Kepingan 90°</span>
            <input
              type="checkbox"
              checked={allowRotation}
              onChange={(e) => setAllowRotation(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>

          {/* Upload New Image or Switch Preset */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ganti Gambar (Opsional)
            </p>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950 px-3 py-3 text-xs font-medium text-slate-300 hover:border-emerald-400">
              <Upload className="h-4 w-4 text-emerald-400" />
              <span>{file ? file.name : "Pilih foto baru dari perangkat..."}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0] || null;
                  setFile(picked);
                  if (picked) setSelectedPreset("");
                }}
              />
            </label>

            {presets.length > 0 && (
              <div className="grid grid-cols-3 gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setSelectedPreset(selectedPreset === p.id ? "" : p.id);
                    }}
                    className={`overflow-hidden rounded-lg border text-left transition ${
                      selectedPreset === p.id
                        ? "border-emerald-400 ring-1 ring-emerald-400"
                        : "border-slate-800 opacity-80 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={apiUrl(p.preview_url)}
                      alt={p.title}
                      className="h-12 w-full object-cover"
                    />
                    <span className="block truncate px-1.5 py-1 text-[10px] font-medium text-slate-200">
                      {p.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleRestart}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-60"
          >
            <RotateCcw className="h-4 w-4" />
            {busy ? "Memproses..." : "Acak Ulang / Mulai Ronde Baru"}
          </button>

          {/* Kick players */}
          {otherPlayers.length > 0 && (
            <div className="border-t border-slate-800 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Kelola Pemain
              </p>
              <div className="space-y-1.5">
                {otherPlayers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="text-xs font-semibold text-slate-200">
                        {p.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleKick(p.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      <UserX className="h-3 w-3" />
                      Kick
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </NativeModalDialog>
  );
};
