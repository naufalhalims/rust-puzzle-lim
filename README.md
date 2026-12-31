# Mabar Puzzle — Multiplayer Classic Jigsaw (Rust + SSE + React)

Game puzzle **Jigsaw Klasik Interlocking** multiplayer realtime berbasis **Rust (`Axum` + `Tokio` + `image` + SSE)** dengan monorepo **TypeScript (`packages/puzzle-core`)** dan **React Mobile-First PWA (`apps/web`)** — dirancang mulus untuk **Laptop (Mouse/Trackpad)** maupun **HP (Pinch-to-Zoom, Pan, Finger-Offset, Tap-to-Spawn)**.

## Arsitektur Monorepo

```text
mabar-puzzle/
├── server/                 # Rust Axum backend: image pipeline, jigsaw generator, SSE broadcaster, static file serving
├── packages/puzzle-core/   # Shared pure-TS core: jigsaw Bezier math, camera zoom/pan, monotonic SSE reducer (siap React Native)
└── apps/web/               # React + TypeScript + Tailwind + HTML5 Canvas 2D (offscreen sprite cache 60 FPS)
```

## Fitur Utama

- **Upload Gambar Bebas + 3 Preset Artistik**: Validasi, resize (max 1600px), & kompresi otomatis di server Rust (`image` crate).
- **Jigsaw Klasik Interlocking**: Kurva Cubic Bezier $C^1$-smooth simetris yang saling mengunci rapat, di-bake sekali ke offscreen bitmap cache agar stabil **60 FPS** hingga 120 kepingan.
- **Realtime SSE Mabar** (mengadopsi pola produksi ArahCPNS & Undercover):
  - Monotonic state version (`version`) + fallback resync otomatis saat reconnect/tab aktif kembali.
  - Isolasi sesi per-tab (`sessionStorage`) + auto-reconnect tanpa hilang skor.
  - Kode room 6 karakter anti-ambigu (`?room=XXXXXX`), nickname unik case-insensitive, & auto host transfer setelah 30 detik.
  - Soft piece locking dengan lease 15 detik agar pemain tidak saling rebutan kepingan.
  - Live drag interpolation (60 FPS lerp), magnetic snap + streak score, radar ping lokasi (`Alt+Klik` / tombol Ping), quick emotes, & podium akhir.
- **Split Area Sisi Acak ↔ Sisi Papan Pasang**:
  - **Desktop**: Sisi Acak di kiri (filter `Semua`/`Tepi`/`Acak Lokal`), drag langsung ke Papan Pasang kanan.
  - **HP**: Papan Pasang dominan di atas + Sisi Acak strip horizontal di bawah, lengkap dengan **Tap-to-Spawn** & **Touch Finger-Offset (+42px)** agar jari tidak menutupi kepingan.
- **Zoom In, Zoom Out & Geser (Pan)**:
  - Scroll wheel / pinch zoom-to-cursor (`25%` – `400%`), tombol HUD (`−`, `%`, `+`, `Fit`), drag area kosong / `Space + Drag` / 2-jari pan.

## Menjalankan Secara Lokal

### 1. Build Frontend React
```bash
bun install
bun run build:web
```

### 2. Jalankan Server Rust (melayani API + SSE + Frontend sekaligus)
```bash
cd server
# Linux / macOS / Windows (dengan MSVC):
cargo run --release

# Windows dengan toolchain GNU (MinGW/gcc):
cargo +stable-x86_64-pc-windows-gnu run --release
```
Buka **`http://localhost:3002`** (atau buka di HP dalam Wi-Fi yang sama lewat `http://<IP-LAPTOP>:3002`).

### 3. Mode Pengembangan (Hot Reload Frontend + Rust API)
Terminal 1 (Rust API di port `3002`):
```bash
cd server && cargo run
```
Terminal 2 (Vite dev server di port `5173`, auto-proxy `/api` ke `3002`):
```bash
bun run dev:web
```

## Menjalankan Test
```bash
cd server
cargo test
# atau di Windows GNU:
cargo +stable-x86_64-pc-windows-gnu test
```
