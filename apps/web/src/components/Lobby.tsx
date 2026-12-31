import React, { useEffect, useRef, useState } from "react";
import {
  ImagePlus,
  Sparkles,
  Users,
  Grid3X3,
  RotateCw,
  Eye,
  ArrowRight,
  Upload,
  Check,
  Puzzle,
  HelpCircle,
  ArrowLeft,
} from "lucide-react";
import type { PresetInfo } from "@mabar-puzzle/core";
import { HowToPlayModal } from "./HowToPlayModal";
import {
  apiUrl,
  createRoom,
  fetchPresets,
  joinRoom,
  loadSavedNickname,
  type RoomJoinResult,
} from "../lib/api";

interface LobbyProps {
  initialRoomCode: string;
  onEnteredRoom: (result: RoomJoinResult, nickname: string) => void;
}

const GRID_OPTIONS = [
  {
    label: "Kilat",
    cols: 3,
    rows: 3,
    pieces: 9,
    badge: null as string | null,
    tip: "Pemanasan cepat (~1–2 mnt). Cocok untuk tes pertama kali atau anak-anak di HP.",
  },
  {
    label: "Santai",
    cols: 4,
    rows: 3,
    pieces: 12,
    badge: null as string | null,
    tip: "Santai di layar HP (~2–3 mnt). Cocok untuk 1–2 pemain dengan kepingan besar.",
  },
  {
    label: "Pas!",
    cols: 6,
    rows: 4,
    pieces: 24,
    badge: "HP & Berdua",
    tip: "Rekomendasi terbaik untuk 2–3 pemain di HP & laptop (~3–6 mnt).",
  },
  {
    label: "Seru",
    cols: 8,
    rows: 6,
    pieces: 48,
    badge: "Mabar Ideal",
    tip: "Pas untuk mabar 3–5 pemain (~7–12 mnt). Seru & menantang!",
  },
  {
    label: "Ramai",
    cols: 10,
    rows: 8,
    pieces: 80,
    badge: null as string | null,
    tip: "Cocok untuk mabar 4–8 pemain di laptop atau tablet (~12–20 mnt).",
  },
  {
    label: "Epik",
    cols: 12,
    rows: 10,
    pieces: 120,
    badge: null as string | null,
    tip: "Mode maraton untuk 6+ pemain di layar lebar (~20–35 mnt).",
  },
];

export const Lobby: React.FC<LobbyProps> = ({ initialRoomCode, onEnteredRoom }) => {
  const [tab, setTab] = useState<"create" | "join">(
    initialRoomCode ? "join" : "create"
  );
  const [nickname, setNickname] = useState<string>(() => loadSavedNickname());
  const [roomCode, setRoomCode] = useState<string>(initialRoomCode.toUpperCase());

  const [presets, setPresets] = useState<PresetInfo[]>([]);
  const [selectedPreset, setSelectedPreset] = useState<string>("picnic-park");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [gridIndex, setGridIndex] = useState<number>(2); // default 6x4 (24)
  const [allowRotation, setAllowRotation] = useState<boolean>(false);
  const [ghostPreviewAllowed, setGhostPreviewAllowed] = useState<boolean>(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetchPresets()
      .then((list) => {
        setPresets(list);
        if (list.length > 0) setSelectedPreset(list[0].id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!uploadedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(uploadedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [uploadedFile]);

  const handleFilePick = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("File harus berupa gambar (JPEG, PNG, WebP, atau GIF).");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError("Ukuran gambar maksimal 12 MB.");
      return;
    }
    setError(null);
    setUploadedFile(file);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nickname.trim();
    if (!clean) {
      setError("Masukkan nickname dulu agar teman mengenalimu.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const grid = GRID_OPTIONS[gridIndex];
      const res = await createRoom({
        name: clean,
        cols: grid.cols,
        rows: grid.rows,
        allowRotation,
        ghostPreviewAllowed,
        presetId: uploadedFile ? undefined : selectedPreset,
        file: uploadedFile,
      });
      onEnteredRoom(res, clean);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat room.");
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim();
    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanName) {
      setError("Masukkan nickname dulu.");
      return;
    }
    if (cleanCode.length < 4) {
      setError("Masukkan kode room 6 karakter dari host.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await joinRoom(cleanCode, cleanName);
      onEnteredRoom(res, cleanName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal bergabung ke room.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full overflow-y-auto bg-[#090e1a] bg-[radial-gradient(ellipse_70%_45%_at_20%_0%,rgba(16,185,129,0.16),transparent_65%),radial-gradient(ellipse_65%_45%_at_85%_12%,rgba(56,189,248,0.14),transparent_65%),radial-gradient(ellipse_60%_40%_at_50%_100%,rgba(245,158,11,0.08),transparent_60%)] px-4 py-5 sm:py-8">
      <div className="mx-auto max-w-4xl">
        {/* Unified MabarSini Top Nav */}
        <nav className="mb-5 flex items-center justify-between gap-2">
          <a
            href="https://mabarsini.com"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/85 px-3 py-1.5 text-xs font-bold text-slate-300 backdrop-blur-md transition hover:border-emerald-400/50 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-emerald-400" />
            <span>MabarSini</span>
          </a>
          <button
            type="button"
            onClick={() => setShowRules(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/85 px-3 py-1.5 text-xs font-bold text-slate-200 backdrop-blur-md transition hover:border-sky-400/50 hover:text-white"
          >
            <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
            <span>Cara Main &amp; Aturan</span>
          </button>
        </nav>

        {/* Hero Header */}
        <header className="mb-6 flex flex-col items-center text-center sm:mb-8">
          <div className="mb-2 flex items-center justify-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <Puzzle className="h-5 w-5" />
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Mabar{" "}
              <span className="bg-gradient-to-r from-emerald-400 to-sky-400 bg-clip-text text-transparent">
                Puzzle
              </span>
            </h1>
          </div>
          <p className="max-w-md text-sm text-slate-400">
            Unggah foto atau pilih ilustrasi, bagikan kode room, lalu susun puzzle bareng teman.
          </p>
        </header>

        {/* Main Card */}
        <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-2xl shadow-black/50 backdrop-blur-xl">
          {/* Tabs */}
          <div className="grid grid-cols-2 border-b border-slate-800 bg-slate-950/60 p-1.5">
            <button
              type="button"
              onClick={() => {
                setTab("create");
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
                tab === "create"
                  ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Sparkles className="h-4 w-4" />
              Buat Room Baru
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("join");
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
                tab === "join"
                  ? "bg-sky-500 text-slate-950 shadow-lg shadow-sky-500/20"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Users className="h-4 w-4" />
              Gabung Room
            </button>
          </div>

          <div className="p-5 sm:p-7">
            {error && (
              <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                {error}
              </div>
            )}

            {tab === "create" ? (
              <form onSubmit={handleCreate} className="space-y-6">
                {/* Nickname */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Nickname Kamu
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Contoh: Halim, Siska, Budi..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/90 px-4 py-3 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                {/* Image Upload + Presets */}
                <div className="grid gap-5 lg:grid-cols-2">
                  <div>
                    <label className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
                      <span>Unggah Gambar Sendiri</span>
                      {uploadedFile && (
                        <button
                          type="button"
                          onClick={() => setUploadedFile(null)}
                          className="text-rose-400 hover:text-rose-300"
                        >
                          Hapus Upload
                        </button>
                      )}
                    </label>

                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragActive(false);
                        handleFilePick(e.dataTransfer.files?.[0]);
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`group relative flex min-h-[190px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed p-4 text-center transition ${
                        dragActive
                          ? "border-emerald-400 bg-emerald-500/10"
                          : uploadedFile
                            ? "border-emerald-500/60 bg-slate-950"
                            : "border-slate-700 bg-slate-950/70 hover:border-slate-500"
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleFilePick(e.target.files?.[0])}
                      />

                      {previewUrl ? (
                        <div className="relative flex h-full w-full flex-col items-center">
                          <img
                            src={previewUrl}
                            alt="Preview upload"
                            className="max-h-40 w-full rounded-lg object-contain"
                          />
                          <span className="mt-2 truncate max-w-full text-xs font-medium text-emerald-300">
                            {uploadedFile?.name}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="mb-2.5 rounded-full bg-slate-800/90 p-3 text-emerald-400 transition group-hover:scale-105">
                            <Upload className="h-5 w-5" />
                          </div>
                          <p className="text-sm font-medium text-slate-200">
                            Tap pilih foto atau seret ke sini
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            JPG, PNG, WebP · Maks 12 MB
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Built-in Presets */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Atau Pilih Ilustrasi
                    </label>
                    <div className="grid grid-cols-1 gap-2.5">
                      {presets.map((p) => {
                        const active = !uploadedFile && selectedPreset === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setUploadedFile(null);
                              setSelectedPreset(p.id);
                            }}
                            className={`flex items-center gap-3 rounded-xl border p-2 text-left transition ${
                              active
                                ? "border-emerald-400 bg-emerald-500/10 ring-1 ring-emerald-400/30"
                                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                            }`}
                          >
                            <img
                              src={apiUrl(p.preview_url)}
                              alt={p.title}
                              className="h-12 w-16 shrink-0 rounded-lg object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-white">
                                {p.title}
                              </p>
                              <p className="truncate text-xs text-slate-400">
                                {p.subtitle}
                              </p>
                            </div>
                            {active && (
                              <span className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-slate-950">
                                <Check className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Grid Size & Options */}
                <div className="space-y-4 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
                  <div>
                    <label className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      <Grid3X3 className="h-3.5 w-3.5 text-emerald-400" />
                      Jumlah Kepingan
                    </label>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {GRID_OPTIONS.map((opt, idx) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setGridIndex(idx)}
                          className={`relative flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition ${
                            gridIndex === idx
                              ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                              : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                          }`}
                        >
                          {opt.badge && (
                            <span className="mb-1 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                              {opt.badge}
                            </span>
                          )}
                          <span className="text-sm font-bold">{opt.pieces}</span>
                          <span className="text-[11px] opacity-80">
                            {opt.label} ({opt.cols}×{opt.rows})
                          </span>
                        </button>
                      ))}
                    </div>
                    <p className="mt-2.5 rounded-lg border border-slate-800/80 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
                      <span className="font-bold text-emerald-300">
                        Tip {GRID_OPTIONS[gridIndex].pieces} keping:
                      </span>{" "}
                      {GRID_OPTIONS[gridIndex].tip}
                    </p>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
                      <span className="flex items-center gap-2 text-sm text-slate-200">
                        <RotateCw className="h-4 w-4 text-amber-400" />
                        Putar Kepingan 90°
                      </span>
                      <input
                        type="checkbox"
                        checked={allowRotation}
                        onChange={(e) => setAllowRotation(e.target.checked)}
                        className="h-4 w-4 accent-emerald-500"
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
                      <span className="flex items-center gap-2 text-sm text-slate-200">
                        <Eye className="h-4 w-4 text-sky-400" />
                        Izinkan Bayangan Gambar
                      </span>
                      <input
                        type="checkbox"
                        checked={ghostPreviewAllowed}
                        onChange={(e) => setGhostPreviewAllowed(e.target.checked)}
                        className="h-4 w-4 accent-emerald-500"
                      />
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60"
                >
                  {loading ? (
                    <span>Memproses Gambar & Membuat Room...</span>
                  ) : (
                    <>
                      <ImagePlus className="h-4 w-4" />
                      <span>Buat Room Mabar Sekarang</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleJoin} className="mx-auto max-w-md space-y-5 py-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Kode Room (6 Karakter)
                  </label>
                  <input
                    type="text"
                    maxLength={8}
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: 7K9M2P"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3.5 text-center font-mono text-xl font-bold tracking-[0.28em] text-sky-300 uppercase placeholder-slate-600 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Nickname Kamu
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Masukkan nama panggilan unik..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white placeholder-slate-500 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110 disabled:opacity-60"
                >
                  {loading ? (
                    <span>Menyambung ke Room...</span>
                  ) : (
                    <>
                      <Users className="h-4 w-4" />
                      <span>Masuk & Mulai Mabar</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {showRules && <HowToPlayModal onClose={() => setShowRules(false)} />}
    </div>
  );
};
