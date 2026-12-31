import React from "react";
import {
  X,
  Puzzle,
  MousePointerClick,
  ZoomIn,
  Radar,
  Trophy,
  Sparkles,
} from "lucide-react";

import { NativeModalDialog } from "./NativeModalDialog";

interface HowToPlayModalProps {
  onClose: () => void;
}

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => {
  return (
    <NativeModalDialog ariaLabelledBy="how-to-play-title" onClose={onClose}>
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900/95 shadow-2xl shadow-black/70">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/35" aria-hidden="true">
              <Puzzle className="h-4 w-4" />
            </span>
            <div>
              <h1 id="how-to-play-title" className="text-base font-extrabold text-white">
                Cara Main &amp; Aturan Mabar Puzzle
              </h1>
              <p className="text-[11px] text-slate-400">
                Susun gambar bareng satu meja tanpa rebutan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Tutup panduan"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[74dvh] space-y-4 overflow-y-auto px-5 py-4 text-sm text-slate-300">
          {/* 3-Step Flow */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              Alur Main Cepat
            </p>
            <ol className="space-y-1.5 text-xs leading-relaxed text-slate-200">
              <li>
                <strong className="text-white">1. Buat Room:</strong> Unggah foto
                kalian atau pilih ilustrasi animasi, lalu pilih jumlah kepingan
                (rekomendasi: <strong>24</strong> untuk berdua/HP,{" "}
                <strong>48</strong> untuk 3–5 orang).
              </li>
              <li>
                <strong className="text-white">2. Ajak Teman Satu Meja:</strong>{" "}
                Klik kode 6 huruf di pojok kiri atas untuk menyalin link undangan.
              </li>
              <li>
                <strong className="text-white">3. Susun Bareng:</strong> Begitu
                kepingan dilepas dekat posisi aslinya, kepingan otomatis menempel
                dan terkunci untuk semua pemain!
              </li>
            </ol>
          </div>

          {/* Example Playthrough */}
          <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-3.5">
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
              Contoh Pembagian Tugas Saat Ketemuan
            </p>
            <p className="text-xs leading-relaxed text-slate-200">
              Misalnya main 4 orang pakai ilustrasi <em>Piknik Ceria</em> (48
              keping): <strong>Andi</strong> fokus pojok kiri-atas (pohon sakura),{" "}
              <strong>Siska</strong> fokus pojok kanan-atas (gazebo merah-putih),{" "}
              <strong>Budi</strong> merakit anak &amp; anjing Corgi di kiri-bawah,
              dan <strong>Rina</strong> merakit jembatan &amp; bebek di kanan-bawah.
              Dalam 7 menit gambar langsung utuh!
            </p>
          </div>

          {/* Controls */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Kontrol di HP &amp; Laptop
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-white">
                  <MousePointerClick className="h-3.5 w-3.5 text-emerald-400" />
                  Pindahkan Kepingan
                </p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Seret langsung dari daftar ke papan, atau <strong>ketuk 1x</strong>{" "}
                  agar kepingan langsung muncul di tengah layar papan.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-white">
                  <ZoomIn className="h-3.5 w-3.5 text-sky-400" />
                  Zoom &amp; Geser Papan
                </p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Scroll / cubit 2 jari untuk zoom (25%–400%). Seret area kosong
                  untuk geser papan, atau tekan <strong>Fit</strong> agar pas layar.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-white">
                  <Radar className="h-3.5 w-3.5 text-amber-400" />
                  Tandai Lokasi &amp; Intip
                </p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Gunakan tombol <strong>Radar</strong> (atau Alt+Klik) untuk
                  memberi sinyal lokasi ke teman, serta tombol{" "}
                  <strong>Gambar</strong> untuk mengintip referensi.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-white">
                  <Trophy className="h-3.5 w-3.5 text-amber-300" />
                  Aturan &amp; Poin Streak
                </p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  1 kepingan hanya bisa dipegang 1 pemain (anti rebutan). Pasang
                  beruntun tanpa salah untuk <strong>bonus +20 poin/streak</strong>{" "}
                  dan rebut Juara #1 di Podium!
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-800 bg-slate-950/70 px-5 py-3">
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 py-2.5 text-sm font-bold text-slate-950 hover:brightness-110"
          >
            Siap Main!
          </button>
        </div>
      </div>
    </NativeModalDialog>
  );
};
