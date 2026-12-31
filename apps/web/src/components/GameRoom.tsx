import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Check,
  Users,
  Volume2,
  VolumeX,
  Settings,
  LogOut,
  Trophy,
  Wifi,
  WifiOff,
  Crown,
  Clock,
  Flame,
  HelpCircle,
} from "lucide-react";
import {
  applyRoomEvent,
  RoomRealtimeClient,
  type ActivityToast,
  type BoardPing,
  type ConnectionStatus,
  type FloatingEmote,
  type PieceState,
  type PlayerAction,
  type RoomSnapshot,
  type SessionIdentity,
} from "@mabar-puzzle/core";
import { apiUrl, fetchRoomState, getAppBasePath, sendPlayerAction } from "../lib/api";
import { buildPieceSpriteCache, type SpriteCacheBundle } from "../lib/spriteCache";
import { sound } from "../lib/sound";
import { PieceTray } from "./PieceTray";
import {
  PuzzleBoard,
  type ExternalDragPreview,
  type PuzzleBoardHandle,
} from "./PuzzleBoard";
import { PodiumModal } from "./PodiumModal";
import { HostModal } from "./HostModal";
import { HowToPlayModal } from "./HowToPlayModal";

interface GameRoomProps {
  session: SessionIdentity;
  initialState: RoomSnapshot;
  onLeave: (reason?: string) => void;
}

function formatClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const GameRoom: React.FC<GameRoomProps> = ({
  session,
  initialState,
  onLeave,
}) => {
  const [room, setRoom] = useState<RoomSnapshot>(initialState);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>("connecting");
  const [spriteCache, setSpriteCache] = useState<SpriteCacheBundle | null>(null);
  const [imageLoading, setImageLoading] = useState<boolean>(true);

  const [toasts, setToasts] = useState<ActivityToast[]>([]);
  const [pings, setPings] = useState<BoardPing[]>([]);
  const [emotes, setEmotes] = useState<FloatingEmote[]>([]);
  const [snapFlashes, setSnapFlashes] = useState<
    Map<number, { at: number; color: string }>
  >(() => new Map());

  const [copied, setCopied] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showPlayers, setShowPlayers] = useState(false);
  const [showHostModal, setShowHostModal] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showPodium, setShowPodium] = useState(
    initialState.phase === "completed"
  );
  const [trayDropHighlight, setTrayDropHighlight] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number>(() =>
    Math.max(0, Date.now() - initialState.started_at)
  );

  // Cross-panel drag state (from Sisi Acak tray to Sisi Papan Pasang)
  const [externalDrag, setExternalDrag] = useState<ExternalDragPreview | null>(
    null
  );
  const trayDragRef = useRef<{
    piece: PieceState;
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    moved: boolean;
    grabbed: boolean;
    lastMoveSentAt: number;
  } | null>(null);

  const boardRef = useRef<PuzzleBoardHandle | null>(null);
  const sseRef = useRef<RoomRealtimeClient | null>(null);
  const leavingRef = useRef(false);
  const roomRef = useRef(room);
  roomRef.current = room;

  const isHost = room.host_id === session.playerId;
  const progressPct =
    room.total_pieces > 0
      ? Math.round((room.snapped_pieces / room.total_pieces) * 100)
      : 0;

  const pushToast = useCallback((toast: ActivityToast) => {
    setToasts((prev) => [...prev.slice(-3), toast]);
  }, []);

  // Load room image and bake classic interlocking jigsaw offscreen sprite cache
  useEffect(() => {
    let cancelled = false;
    setImageLoading(true);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const cache = buildPieceSpriteCache(img, roomRef.current);
      setSpriteCache(cache);
      setImageLoading(false);
    };
    img.onerror = () => {
      if (!cancelled) setImageLoading(false);
    };
    img.src = apiUrl(room.image_url);
    return () => {
      cancelled = true;
    };
  }, [room.image_url, room.image_rev, room.settings.cols, room.settings.rows]);

  // Running game timer
  useEffect(() => {
    if (room.phase === "completed" && room.completed_at) {
      setElapsedMs(Math.max(0, room.completed_at - room.started_at));
      return;
    }
    const id = setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - roomRef.current.started_at));
    }, 1000);
    return () => clearInterval(id);
  }, [room.phase, room.started_at, room.completed_at]);

  // Cleanup expired toasts, pings, and floating emotes
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setToasts((prev) => prev.filter((t) => now - t.createdAt < 3400));
      setPings((prev) => prev.filter((p) => now - p.createdAt < 3400));
      setEmotes((prev) => prev.filter((e) => now - e.createdAt < 2300));
    }, 500);
    return () => clearInterval(id);
  }, []);

  const resyncFullState = useCallback(async () => {
    if (leavingRef.current) return;
    try {
      const fresh = await fetchRoomState(session.roomCode);
      setRoom((prev) => (fresh.version >= prev.version ? fresh : prev));
    } catch {
      // Ignore transient network hiccup; SSE reconnect will retry
    }
  }, [session.roomCode]);

  // Connect SSE stream + visibilitychange mobile foreground resync
  useEffect(() => {
    const client = new RoomRealtimeClient({
      baseUrl: getAppBasePath(),
      roomCode: session.roomCode,
      token: session.token,
      onStatusChange: setConnStatus,
      onResyncNeeded: () => {
        void resyncFullState();
      },
      onEvent: (eventName, version, data) => {
        let shouldResync = false;
        let wasKicked = false;

        setRoom((prev) => {
          const applied = applyRoomEvent(prev, eventName, version, data);
          if (!applied) return prev;
          if (applied.needsResync) shouldResync = true;
          if (applied.toast) pushToast(applied.toast);
          if (applied.ping) {
            sound.playPing();
            setPings((list) => [...list.slice(-6), applied.ping!]);
          }
          if (applied.emote) {
            setEmotes((list) => [...list.slice(-8), applied.emote!]);
          }
          if (applied.snappedPieceId !== undefined) {
            const p = applied.state.players.find(
              (pl) => pl.id === applied.snappedByPlayerId
            );
            sound.playSnap(p?.streak ?? 1);
            setSnapFlashes((prevMap) => {
              const next = new Map(prevMap);
              next.set(applied.snappedPieceId!, {
                at: Date.now(),
                color: p?.color ?? "#10b981",
              });
              return next;
            });
          }
          if (applied.completedNow) {
            sound.playVictory();
            setShowPodium(true);
          }
          if (applied.kickedPlayerId === session.playerId) {
            wasKicked = true;
          }
          return applied.state;
        });

        if (wasKicked) {
          leavingRef.current = true;
          client.close();
          onLeave("Kamu telah dikeluarkan dari room oleh host.");
          return;
        }
        if (shouldResync) {
          void resyncFullState();
        }
      },
    });

    sseRef.current = client;
    client.connect();

    const onVisibility = () => {
      if (document.visibilityState === "visible" && !leavingRef.current) {
        void resyncFullState();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      client.close();
      sseRef.current = null;
    };
  }, [session.roomCode, session.token, session.playerId, onLeave, pushToast, resyncFullState]);

  const sendAction = useCallback(
    async (action: PlayerAction): Promise<Record<string, unknown> | null> => {
      try {
        return await sendPlayerAction(session.roomCode, session.token, action);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Aksi gagal dikirim.";
        if (action.type !== "move") {
          pushToast({
            id: `err_${Date.now()}`,
            text: msg,
            color: "#f43f5e",
            createdAt: Date.now(),
          });
        }
        return null;
      }
    },
    [session.roomCode, session.token, pushToast]
  );

  // Tap-to-Spawn from Sisi Acak -> center of user's current board viewport (great on HP!)
  const handleSpawnToBoard = useCallback(
    async (piece: PieceState) => {
      const center = boardRef.current?.getViewportCenterWorld() ?? {
        x: roomRef.current.board_width / 2,
        y: roomRef.current.board_height / 2,
      };
      const jitterX = (Math.random() - 0.5) * 32;
      const jitterY = (Math.random() - 0.5) * 32;
      const wx = center.x - roomRef.current.piece_width / 2 + jitterX;
      const wy = center.y - roomRef.current.piece_height / 2 + jitterY;

      sound.playGrab();
      const grabbed = await sendAction({ type: "grab", piece_id: piece.id });
      if (!grabbed) return;
      await sendAction({
        type: "drop",
        piece_id: piece.id,
        x: wx,
        y: wy,
        zone: "board",
        rotation: piece.rotation,
      });
    },
    [sendAction]
  );

  // Cross-panel drag: Sisi Acak (PieceTray) -> Sisi Papan Pasang (PuzzleBoard)
  const handleStartTrayDrag = useCallback(
    (piece: PieceState, e: React.PointerEvent<HTMLButtonElement>) => {
      // On touch horizontal scroll, allow short tap to spawn or intentional drag out of tray
      trayDragRef.current = {
        piece,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        grabbed: false,
        lastMoveSentAt: 0,
      };
    },
    []
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const td = trayDragRef.current;
      if (!td || td.pointerId !== e.pointerId) return;

      const dx = e.clientX - td.startX;
      const dy = e.clientY - td.startY;
      const dist = Math.hypot(dx, dy);

      // On touch horizontal tray, ignore horizontal scrolling gesture unless pulling upward onto board
      if (!td.moved) {
        if (td.pointerType === "touch") {
          if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.15) {
            // User is scrolling the horizontal tray strip on HP
            trayDragRef.current = null;
            return;
          }
          if (dist < 14) return;
        } else {
          if (dist < 8) return;
        }

        td.moved = true;
        td.grabbed = true;
        sound.playGrab();
        void sendAction({ type: "grab", piece_id: td.piece.id });
      }

      setExternalDrag({
        pieceId: td.piece.id,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: td.pointerType,
      });

      // Stream realtime SSE move once dragged onto the board canvas
      if (boardRef.current?.isClientInsideBoard(e.clientX, e.clientY)) {
        const now = Date.now();
        if (now - td.lastMoveSentAt >= 85) {
          td.lastMoveSentAt = now;
          const yBias = td.pointerType === "touch" ? 42 : 0;
          const wp = boardRef.current.clientToWorld(e.clientX, e.clientY - yBias);
          if (wp) {
            void sendAction({
              type: "move",
              piece_id: td.piece.id,
              x: wp.x - roomRef.current.piece_width / 2,
              y: wp.y - roomRef.current.piece_height / 2,
              zone: "board",
              rotation: td.piece.rotation,
            });
          }
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const td = trayDragRef.current;
      if (!td || td.pointerId !== e.pointerId) return;
      trayDragRef.current = null;
      setExternalDrag(null);

      // Quick tap without dragging -> Tap-to-Spawn straight onto the board!
      if (!td.moved) {
        void handleSpawnToBoard(td.piece);
        return;
      }

      if (boardRef.current?.isClientInsideBoard(e.clientX, e.clientY)) {
        const yBias = td.pointerType === "touch" ? 42 : 0;
        const wp = boardRef.current.clientToWorld(e.clientX, e.clientY - yBias);
        if (wp) {
          void sendAction({
            type: "drop",
            piece_id: td.piece.id,
            x: wp.x - roomRef.current.piece_width / 2,
            y: wp.y - roomRef.current.piece_height / 2,
            zone: "board",
            rotation: td.piece.rotation,
          }).then((res) => {
            if (res && !res.snapped) sound.playDrop();
          });
          return;
        }
      }

      // Dropped outside board -> return cleanly to tray
      void sendAction({
        type: "drop",
        piece_id: td.piece.id,
        x: 0,
        y: 0,
        zone: "tray",
        rotation: td.piece.rotation,
      });
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [handleSpawnToBoard, sendAction]);

  const handleCopyInvite = async () => {
    const base = getAppBasePath();
    const url = `${window.location.origin}${base}/?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      pushToast({
        id: `copy_${Date.now()}`,
        text: `Link room ${room.code} disalin! Kirim ke teman untuk mabar.`,
        color: "#10b981",
        createdAt: Date.now(),
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({
        id: `copy_fallback_${Date.now()}`,
        text: `Bagikan kode room: ${room.code}`,
        color: "#38bdf8",
        createdAt: Date.now(),
      });
    }
  };

  const handleLeaveRoom = async () => {
    // Close SSE BEFORE sending leave so we avoid 404 reconnect races (ArahCPNS lesson!)
    leavingRef.current = true;
    sseRef.current?.close();
    await sendPlayerAction(session.roomCode, session.token, { type: "leave" }).catch(
      () => {}
    );
    onLeave();
  };

  const sortedPlayers = useMemo(() => {
    return [...room.players].sort((a, b) => b.score - a.score);
  }, [room.players]);

  const extSprite =
    externalDrag && spriteCache ? spriteCache.sprites.get(externalDrag.pieceId) : null;
  const extInsideBoard =
    externalDrag && boardRef.current
      ? boardRef.current.isClientInsideBoard(externalDrag.clientX, externalDrag.clientY)
      : false;

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-slate-950">
      {/* Top Bar */}
      <header className="z-30 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-900/95 px-2.5 backdrop-blur-md sm:px-4">
        {/* Left: Room Code + Invite + Live SSE Dot */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleCopyInvite}
            title="Salin link undangan mabar"
            className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 font-mono text-xs font-bold tracking-wider text-emerald-300 transition hover:border-emerald-400"
          >
            <span>{room.code}</span>
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          <span
            title={connStatus === "connected" ? "Terhubung" : "Menyambung ulang..."}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              connStatus === "connected"
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            {connStatus === "connected" ? (
              <Wifi className="h-3 w-3" />
            ) : (
              <WifiOff className="h-3 w-3 animate-pulse" />
            )}
            <span className="hidden md:inline">
              {connStatus === "connected" ? "Online" : "Menyambung..."}
            </span>
          </span>
        </div>

        {/* Center: Progress Bar + Timer */}
        <div className="flex flex-1 max-w-xs items-center gap-2.5 px-1 sm:max-w-sm">
          <div className="flex-1">
            <div className="mb-0.5 flex items-center justify-between text-[11px]">
              <span className="font-bold text-white">
                {room.snapped_pieces}/{room.total_pieces}
              </span>
              <span className="font-mono text-slate-400">{progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-300"
              />
            </div>
          </div>

          <span className="hidden items-center gap-1 rounded-lg bg-slate-950 px-2 py-1 font-mono text-xs text-slate-300 sm:inline-flex">
            <Clock className="h-3.5 w-3.5 text-sky-400" />
            {formatClock(elapsedMs)}
          </span>
        </div>

        {/* Right: Players, Sound, Podium/Host, Leave */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowPlayers((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
          >
            <Users className="h-3.5 w-3.5 text-sky-400" />
            <span>{room.players.filter((p) => p.connected).length}</span>
          </button>

          {room.phase === "completed" && (
            <button
              type="button"
              onClick={() => setShowPodium(true)}
              className="rounded-xl border border-amber-400/50 bg-amber-500/20 p-1.5 text-amber-300 hover:bg-amber-500/30"
              title="Lihat Podium"
            >
              <Trophy className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowRules(true)}
            className="rounded-xl border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:border-sky-400/50 hover:text-sky-300"
            title="Cara Main & Aturan"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !muted;
              sound.muted = next;
              setMuted(next);
            }}
            className="rounded-xl border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:text-white"
            title={muted ? "Aktifkan suara" : "Matikan suara"}
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-slate-500" />
            ) : (
              <Volume2 className="h-4 w-4 text-emerald-400" />
            )}
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => setShowHostModal(true)}
              className="rounded-xl border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
              title="Pengaturan Host & Ganti Gambar"
            >
              <Settings className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleLeaveRoom()}
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
            title="Keluar dari room"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Desktop = Left Sisi Acak + Right Board; Mobile = Top Board + Bottom Sisi Acak */}
      <main className="relative flex flex-1 flex-col-reverse overflow-hidden lg:flex-row">
        <PieceTray
          pieces={room.pieces}
          players={room.players}
          myPlayerId={session.playerId}
          spriteCache={spriteCache}
          onStartTrayDrag={handleStartTrayDrag}
          onSpawnToBoard={handleSpawnToBoard}
          trayDropHighlight={trayDropHighlight}
        />

        <PuzzleBoard
          ref={boardRef}
          room={room}
          myPlayerId={session.playerId}
          spriteCache={spriteCache}
          pings={pings}
          snapFlashes={snapFlashes}
          externalDrag={externalDrag}
          onSendAction={sendAction}
          onTrayHighlightChange={setTrayDropHighlight}
        />

        {/* Loading Overlay while baking jigsaw sprites */}
        {imageLoading && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs">
            <div className="rounded-2xl border border-slate-700 bg-slate-900 px-5 py-3.5 text-sm font-semibold text-slate-200 shadow-2xl">
              Menyiapkan puzzle...
            </div>
          </div>
        )}

        {/* Players & Live Score Popover */}
        {showPlayers && (
          <div className="animate-pop-in absolute top-2 right-3 z-40 w-64 rounded-2xl border border-slate-700/90 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Pemain ({room.players.length})
              </span>
            </div>
            <div className="max-h-60 space-y-1.5 overflow-y-auto">
              {sortedPlayers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-2.5 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        p.connected ? "" : "opacity-35"
                      }`}
                      style={{ backgroundColor: p.color }}
                    />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 truncate text-xs font-bold text-white">
                        <span className="truncate">{p.name}</span>
                        {p.id === room.host_id && (
                          <Crown className="h-3 w-3 shrink-0 text-amber-400" />
                        )}
                        {p.id === session.playerId && (
                          <span className="text-[10px] font-normal text-slate-400">
                            (Kamu)
                          </span>
                        )}
                      </p>
                      <p className="flex items-center gap-1.5 text-[10px] text-slate-400">
                        <span>{p.snapped_count} pasang</span>
                        {p.streak >= 2 && (
                          <span className="inline-flex items-center text-amber-300">
                            <Flame className="h-2.5 w-2.5" />
                            {p.streak}x
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-extrabold text-emerald-300">
                    {p.score}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Activity Toasts */}
        <div className="pointer-events-none absolute top-14 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-1.5">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="animate-pop-in flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/90 px-3.5 py-1.5 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur-md"
            >
              {t.color && (
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: t.color }}
                />
              )}
              <span>{t.text}</span>
            </div>
          ))}
        </div>

        {/* Floating Quick Emotes */}
        <div className="pointer-events-none absolute bottom-20 left-1/2 z-30 flex -translate-x-1/2 gap-3">
          {emotes.map((em) => (
            <div
              key={em.id}
              className="animate-float-emote flex flex-col items-center"
            >
              <span className="text-3xl drop-shadow-lg">{em.emoji}</span>
              <span
                style={{ backgroundColor: em.color }}
                className="rounded-full px-2 py-0.5 text-[10px] font-bold text-slate-950"
              >
                {em.playerName}
              </span>
            </div>
          ))}
        </div>
      </main>

      {/* Floating Jigsaw Preview while dragging over Sisi Acak before entering Board */}
      {externalDrag && extSprite?.dataUrl && !extInsideBoard && (
        <img
          src={extSprite.dataUrl}
          alt="Dragging piece"
          style={{
            left: externalDrag.clientX,
            top:
              externalDrag.clientY -
              (externalDrag.pointerType === "touch" ? 42 : 0),
          }}
          className="pointer-events-none fixed z-50 h-24 w-24 -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.75)]"
        />
      )}

      {/* Modals */}
      {showPodium && (
        <PodiumModal
          room={room}
          isHost={isHost}
          onClose={() => setShowPodium(false)}
          onOpenHostModal={() => setShowHostModal(true)}
        />
      )}

      {showHostModal && isHost && (
        <HostModal
          room={room}
          token={session.token}
          onClose={() => setShowHostModal(false)}
        />
      )}

      {showRules && <HowToPlayModal onClose={() => setShowRules(false)} />}
    </div>
  );
};
