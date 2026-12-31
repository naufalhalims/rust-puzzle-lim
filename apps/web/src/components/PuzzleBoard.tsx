import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  Grid,
  Image as ImageIcon,
  Radar,
  RotateCw,
  Hand,
  X,
} from "lucide-react";
import {
  fitBoardToViewport,
  panCamera,
  screenToWorld,
  worldToScreen,
  zoomAtPoint,
  type BoardPing,
  type CameraState,
  type PieceState,
  type PlayerAction,
  type PlayerPublic,
  type RoomSnapshot,
} from "@mabar-puzzle/core";
import { hitTestPiece, type SpriteCacheBundle } from "../lib/spriteCache";
import { apiUrl } from "../lib/api";
import { sound } from "../lib/sound";

export interface ExternalDragPreview {
  pieceId: number;
  clientX: number;
  clientY: number;
  pointerType: string;
}

export interface PuzzleBoardHandle {
  getViewportCenterWorld: () => { x: number; y: number };
  clientToWorld: (clientX: number, clientY: number) => { x: number; y: number } | null;
  isClientInsideBoard: (clientX: number, clientY: number) => boolean;
  fitBoard: () => void;
}

interface PuzzleBoardProps {
  room: RoomSnapshot;
  myPlayerId: string;
  spriteCache: SpriteCacheBundle | null;
  pings: BoardPing[];
  snapFlashes: Map<number, { at: number; color: string }>;
  externalDrag: ExternalDragPreview | null;
  onSendAction: (action: PlayerAction) => Promise<Record<string, unknown> | null>;
  onTrayHighlightChange: (highlighted: boolean) => void;
}

const TOUCH_DRAG_OFFSET_Y = 42;
const QUICK_EMOTES = ["🔥", "👏", "👀", "😂", "🎉"];

export const PuzzleBoard = forwardRef<PuzzleBoardHandle, PuzzleBoardProps>(
  (
    {
      room,
      myPlayerId,
      spriteCache,
      pings,
      snapFlashes,
      externalDrag,
      onSendAction,
      onTrayHighlightChange,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const [camera, setCamera] = useState<CameraState>({ x: 40, y: 40, scale: 0.75 });
    const cameraRef = useRef<CameraState>(camera);
    cameraRef.current = camera;

    const [ghostLevel, setGhostLevel] = useState<number>(1); // 0=0%, 1=18%, 2=36%
    const [showGrid, setShowGrid] = useState<boolean>(true);
    const [showPeek, setShowPeek] = useState<boolean>(false);
    const [pingMode, setPingMode] = useState<boolean>(false);
    const [panToolMode, setPanToolMode] = useState<boolean>(false);
    const [selectedPieceId, setSelectedPieceId] = useState<number | null>(null);

    // Keep fresh references for rAF render loop
    const roomRef = useRef(room);
    roomRef.current = room;
    const spriteCacheRef = useRef(spriteCache);
    spriteCacheRef.current = spriteCache;
    const pingsRef = useRef(pings);
    pingsRef.current = pings;
    const snapFlashesRef = useRef(snapFlashes);
    snapFlashesRef.current = snapFlashes;
    const externalDragRef = useRef(externalDrag);
    externalDragRef.current = externalDrag;
    const ghostOpacityRef = useRef(0.18);
    ghostOpacityRef.current =
      room.settings.ghost_preview_allowed
        ? [0, 0.18, 0.36][ghostLevel] ?? 0.18
        : 0;
    const showGridRef = useRef(showGrid);
    showGridRef.current = showGrid;

    // Smooth client-side interpolation for remote players' pieces
    const visualPosRef = useRef<Map<number, { x: number; y: number }>>(new Map());

    // Local active drag state (dragging a piece already on the board)
    const localDragRef = useRef<{
      pieceId: number;
      pointerId: number;
      pointerType: string;
      offsetX: number;
      offsetY: number;
      worldX: number;
      worldY: number;
      rotation: 0 | 90 | 180 | 270;
      lastMoveSentAt: number;
      lastSentX: number;
      lastSentY: number;
      clientX: number;
      clientY: number;
    } | null>(null);

    // Multi-pointer tracking for pan & 2-finger pinch zoom
    const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const panRef = useRef<{
      pointerId: number;
      lastX: number;
      lastY: number;
    } | null>(null);
    const pinchRef = useRef<{
      dist: number;
      midX: number;
      midY: number;
    } | null>(null);
    const spaceHeldRef = useRef(false);
    const userAdjustedCameraRef = useRef(false);

    const playerMap = useMemo(() => {
      const m = new Map<string, PlayerPublic>();
      for (const p of room.players) m.set(p.id, p);
      return m;
    }, [room.players]);
    const playerMapRef = useRef(playerMap);
    playerMapRef.current = playerMap;

    const fitBoard = useCallback(() => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const isCompact = rect.width < 640;
      const next = fitBoardToViewport(
        roomRef.current.board_width,
        roomRef.current.board_height,
        rect.width,
        rect.height,
        isCompact
          ? { paddingX: 8, paddingTop: 44, paddingBottom: 52, maxScale: 2.5 }
          : { paddingX: 18, paddingTop: 18, paddingBottom: 22, maxScale: 2.5 }
      );
      userAdjustedCameraRef.current = false;
      cameraRef.current = next;
      setCamera(next);
    }, []);

    // Auto-fit when board dimensions or image revision changes
    useEffect(() => {
      userAdjustedCameraRef.current = false;
      const id = requestAnimationFrame(() => {
        fitBoard();
      });
      return () => cancelAnimationFrame(id);
    }, [room.board_width, room.board_height, room.image_rev, fitBoard]);

    useImperativeHandle(
      ref,
      () => ({
        getViewportCenterWorld: () => {
          const el = containerRef.current;
          if (!el) {
            return {
              x: roomRef.current.board_width / 2,
              y: roomRef.current.board_height / 2,
            };
          }
          const rect = el.getBoundingClientRect();
          return screenToWorld(cameraRef.current, rect.width / 2, rect.height / 2);
        },
        clientToWorld: (clientX: number, clientY: number) => {
          const el = containerRef.current;
          if (!el) return null;
          const rect = el.getBoundingClientRect();
          return screenToWorld(
            cameraRef.current,
            clientX - rect.left,
            clientY - rect.top
          );
        },
        isClientInsideBoard: (clientX: number, clientY: number) => {
          const el = containerRef.current;
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          return (
            clientX >= rect.left &&
            clientX <= rect.right &&
            clientY >= rect.top &&
            clientY <= rect.bottom
          );
        },
        fitBoard,
      }),
      [fitBoard]
    );

    const rotateCurrentPiece = useCallback(async () => {
      if (!roomRef.current.settings.allow_rotation) return;
      const drag = localDragRef.current;
      if (drag) {
        const nextRot = ((drag.rotation + 90) % 360) as 0 | 90 | 180 | 270;
        drag.rotation = nextRot;
        sound.playGrab();
        await onSendAction({
          type: "rotate",
          piece_id: drag.pieceId,
          rotation: nextRot,
        });
        return;
      }
      if (selectedPieceId !== null) {
        const piece = roomRef.current.pieces.find((p) => p.id === selectedPieceId);
        if (piece && piece.zone === "board") {
          const nextRot = ((piece.rotation + 90) % 360) as 0 | 90 | 180 | 270;
          sound.playGrab();
          await onSendAction({
            type: "rotate",
            piece_id: piece.id,
            rotation: nextRot,
          });
        }
      }
    }, [onSendAction, selectedPieceId]);

    // Keyboard shortcuts: Space for pan, R for rotate, +/-/0 for zoom
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        ) {
          return;
        }
        if (e.code === "Space") {
          spaceHeldRef.current = true;
        } else if (e.key === "r" || e.key === "R") {
          void rotateCurrentPiece();
        } else if (e.key === "=" || e.key === "+") {
          const el = containerRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          userAdjustedCameraRef.current = true;
          setCamera((c) => {
            const n = zoomAtPoint(c, c.scale * 1.2, rect.width / 2, rect.height / 2);
            cameraRef.current = n;
            return n;
          });
        } else if (e.key === "-" || e.key === "_") {
          const el = containerRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          userAdjustedCameraRef.current = true;
          setCamera((c) => {
            const n = zoomAtPoint(c, c.scale / 1.2, rect.width / 2, rect.height / 2);
            cameraRef.current = n;
            return n;
          });
        } else if (e.key === "0") {
          fitBoard();
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space") {
          spaceHeldRef.current = false;
        }
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
      };
    }, [fitBoard, rotateCurrentPiece]);

    // Non-passive wheel zoom-to-cursor listener
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 0.0016);
        userAdjustedCameraRef.current = true;
        setCamera((prev) => {
          const next = zoomAtPoint(prev, prev.scale * factor, sx, sy);
          cameraRef.current = next;
          return next;
        });
      };
      el.addEventListener("wheel", onWheel, { passive: false });
      return () => el.removeEventListener("wheel", onWheel);
    }, []);

    // ResizeObserver: keep canvas crisp and auto re-fit until the user manually zooms/pans
    useEffect(() => {
      const el = containerRef.current;
      const canvas = canvasRef.current;
      if (!el || !canvas) return;
      const resize = () => {
        const rect = el.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        canvas.height = Math.max(1, Math.floor(rect.height * dpr));
        canvas.style.width = `${rect.width}px`;
        canvas.style.height = `${rect.height}px`;
        if (!userAdjustedCameraRef.current && rect.width > 0 && rect.height > 0) {
          fitBoard();
        }
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      return () => ro.disconnect();
    }, [fitBoard]);

    // Main 60 FPS Canvas render loop (lerp remote pieces, snap glow, pings, auto-edge pan)
    useEffect(() => {
      let rafId = 0;

      const draw = () => {
        const canvas = canvasRef.current;
        const el = containerRef.current;
        if (canvas && el) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const dpr = canvas.width / Math.max(1, el.clientWidth);
            const viewW = el.clientWidth;
            const viewH = el.clientHeight;
            const currentRoom = roomRef.current;
            const cache = spriteCacheRef.current;
            const now = Date.now();

            // Auto-edge pan while dragging near viewport border
            const activeDrag = localDragRef.current;
            if (activeDrag) {
              const rect = el.getBoundingClientRect();
              const sx = activeDrag.clientX - rect.left;
              const sy = activeDrag.clientY - rect.top;
              const edgeZone = 34;
              const panSpeed = 6;
              let pdx = 0;
              let pdy = 0;
              if (sx < edgeZone && sx > 0) pdx = panSpeed;
              else if (sx > viewW - edgeZone && sx < viewW) pdx = -panSpeed;
              if (sy < edgeZone && sy > 0) pdy = panSpeed;
              else if (sy > viewH - edgeZone && sy < viewH) pdy = -panSpeed;
              if (pdx !== 0 || pdy !== 0) {
                const nextCam = panCamera(cameraRef.current, pdx, pdy);
                cameraRef.current = nextCam;
                setCamera(nextCam);
                activeDrag.worldX -= pdx / nextCam.scale;
                activeDrag.worldY -= pdy / nextCam.scale;
              }
            }

            const cam = cameraRef.current;

            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            // 1. Dark studio canvas background
            ctx.fillStyle = "#090e1a";
            ctx.fillRect(0, 0, viewW, viewH);

            // Subtle parallax dot grid in world space
            const dotStep = 40 * cam.scale;
            if (dotStep >= 14) {
              ctx.fillStyle = "rgba(148, 163, 184, 0.12)";
              const startX = ((cam.x % dotStep) + dotStep) % dotStep;
              const startY = ((cam.y % dotStep) + dotStep) % dotStep;
              for (let x = startX; x < viewW; x += dotStep) {
                for (let y = startY; y < viewH; y += dotStep) {
                  ctx.fillRect(x - 1, y - 1, 2, 2);
                }
              }
            }

            // Enter World Space
            ctx.translate(cam.x, cam.y);
            ctx.scale(cam.scale, cam.scale);

            const bw = currentRoom.board_width;
            const bh = currentRoom.board_height;
            const pw = currentRoom.piece_width;
            const ph = currentRoom.piece_height;

            // 2. Puzzle Board Frame & Base
            ctx.save();
            ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
            ctx.shadowBlur = 32 / cam.scale;
            ctx.fillStyle = "#0f172a";
            ctx.fillRect(0, 0, bw, bh);
            ctx.restore();

            // 3. Optional Ghost Reference Image
            if (cache?.sourceImage && ghostOpacityRef.current > 0) {
              ctx.save();
              ctx.globalAlpha = ghostOpacityRef.current;
              ctx.drawImage(cache.sourceImage, 0, 0, bw, bh);
              ctx.restore();
            }

            // 4. Optional Grid Slot Guide
            if (showGridRef.current && currentRoom.phase !== "completed") {
              ctx.save();
              ctx.strokeStyle = "rgba(148, 163, 184, 0.18)";
              ctx.lineWidth = 1 / cam.scale;
              for (let c = 1; c < currentRoom.settings.cols; c++) {
                const gx = c * pw;
                ctx.beginPath();
                ctx.moveTo(gx, 0);
                ctx.lineTo(gx, bh);
                ctx.stroke();
              }
              for (let r = 1; r < currentRoom.settings.rows; r++) {
                const gy = r * ph;
                ctx.beginPath();
                ctx.moveTo(0, gy);
                ctx.lineTo(bw, gy);
                ctx.stroke();
              }
              ctx.restore();
            }

            // Board outer border
            ctx.strokeStyle =
              currentRoom.phase === "completed"
                ? "rgba(251, 191, 36, 0.9)"
                : "rgba(56, 189, 248, 0.55)";
            ctx.lineWidth = 2.5 / cam.scale;
            ctx.strokeRect(0, 0, bw, bh);

            // Helper to draw a piece sprite at world (x, y) with rotation
            const drawPieceSprite = (
              piece: PieceState,
              wx: number,
              wy: number,
              rotation: number,
              opts?: {
                lifted?: boolean;
                highlightColor?: string;
                label?: string;
                alpha?: number;
              }
            ) => {
              const sprite = cache?.sprites.get(piece.id);
              if (!sprite) return;

              ctx.save();
              if (opts?.alpha !== undefined) ctx.globalAlpha = opts.alpha;

              const cx = wx + pw / 2;
              const cy = wy + ph / 2;
              ctx.translate(cx, cy);
              if (rotation !== 0) {
                ctx.rotate((rotation * Math.PI) / 180);
              }

              if (opts?.lifted) {
                ctx.shadowColor = opts.highlightColor || "rgba(0, 0, 0, 0.65)";
                ctx.shadowBlur = (opts.highlightColor ? 18 : 22) / cam.scale;
                ctx.shadowOffsetY = 6 / cam.scale;
              } else if (opts?.highlightColor) {
                ctx.shadowColor = opts.highlightColor;
                ctx.shadowBlur = 16 / cam.scale;
              }

              ctx.drawImage(
                sprite.canvas,
                -pw / 2 - sprite.margin,
                -ph / 2 - sprite.margin,
                sprite.worldWidth,
                sprite.worldHeight
              );
              ctx.restore();

              // Floating player lock tag
              if (opts?.label && opts.highlightColor) {
                ctx.save();
                const fontSize = Math.max(10, Math.min(13, 12)) / cam.scale;
                ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
                const textW = ctx.measureText(opts.label).width;
                const padX = 7 / cam.scale;
                const pillH = 20 / cam.scale;
                const pillW = textW + padX * 2;
                const px = cx - pillW / 2;
                const py = wy - pillH - 6 / cam.scale;

                ctx.fillStyle = opts.highlightColor;
                ctx.beginPath();
                ctx.roundRect(px, py, pillW, pillH, 6 / cam.scale);
                ctx.fill();

                ctx.fillStyle = "#020617";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(opts.label, cx, py + pillH / 2);
                ctx.restore();
              }
            };

            // 5. Draw Snapped Pieces (cleanly interlocked on board!)
            if (currentRoom.phase === "completed" && cache?.sourceImage) {
              // Show crisp seamless finished artwork when completed
              ctx.drawImage(cache.sourceImage, 0, 0, bw, bh);
            } else {
              for (const piece of currentRoom.pieces) {
                if (piece.zone !== "snapped") continue;
                const flash = snapFlashesRef.current.get(piece.id);
                const flashAge = flash ? now - flash.at : 9999;
                const glowColor =
                  flash && flashAge < 850 ? flash.color : undefined;
                drawPieceSprite(piece, piece.x, piece.y, 0, {
                  highlightColor: glowColor,
                });
              }
            }

            // 6. Draw Loose Board Pieces (un-locked first, then remote-locked)
            const remoteLocked: PieceState[] = [];
            for (const piece of currentRoom.pieces) {
              if (piece.zone !== "board") continue;
              if (activeDrag && activeDrag.pieceId === piece.id) continue;
              if (externalDragRef.current && externalDragRef.current.pieceId === piece.id) {
                continue;
              }
              if (piece.locked_by && piece.locked_by !== myPlayerId) {
                remoteLocked.push(piece);
                continue;
              }
              const isSelected = selectedPieceId === piece.id;
              drawPieceSprite(piece, piece.x, piece.y, piece.rotation, {
                lifted: true,
                highlightColor: isSelected ? "#38bdf8" : undefined,
              });
            }

            // 7. Draw Remotely Moved Pieces with smooth 60 FPS lerp
            for (const piece of remoteLocked) {
              const prev = visualPosRef.current.get(piece.id) ?? {
                x: piece.x,
                y: piece.y,
              };
              const nx = prev.x + (piece.x - prev.x) * 0.28;
              const ny = prev.y + (piece.y - prev.y) * 0.28;
              visualPosRef.current.set(piece.id, { x: nx, y: ny });

              const locker = piece.locked_by
                ? playerMapRef.current.get(piece.locked_by)
                : undefined;
              drawPieceSprite(piece, nx, ny, piece.rotation, {
                lifted: true,
                highlightColor: locker?.color ?? "#38bdf8",
                label: locker?.name,
              });
            }

            // 8. Draw Locally Dragged Piece (from board or incoming from Sisi Acak tray)
            const drawSnapHint = (piece: PieceState, wx: number, wy: number, rot: number) => {
              const targetX = piece.col * pw;
              const targetY = piece.row * ph;
              const dist = Math.hypot(wx - targetX, wy - targetY);
              const snapRadius = Math.min(pw, ph) * 0.28;
              const rotOk = !currentRoom.settings.allow_rotation || rot === 0;
              if (dist <= snapRadius && rotOk) {
                ctx.save();
                ctx.strokeStyle = "rgba(16, 185, 129, 0.9)";
                ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
                ctx.lineWidth = 2.5 / cam.scale;
                ctx.setLineDash([6 / cam.scale, 4 / cam.scale]);
                ctx.fillRect(targetX, targetY, pw, ph);
                ctx.strokeRect(targetX, targetY, pw, ph);
                ctx.restore();
                return true;
              }
              return false;
            };

            if (activeDrag) {
              const piece = currentRoom.pieces.find((p) => p.id === activeDrag.pieceId);
              if (piece) {
                const nearSnap = drawSnapHint(
                  piece,
                  activeDrag.worldX,
                  activeDrag.worldY,
                  activeDrag.rotation
                );
                drawPieceSprite(
                  piece,
                  activeDrag.worldX,
                  activeDrag.worldY,
                  activeDrag.rotation,
                  {
                    lifted: true,
                    highlightColor: nearSnap ? "#10b981" : "#38bdf8",
                  }
                );
              }
            } else if (externalDragRef.current) {
              const ext = externalDragRef.current;
              const rect = el.getBoundingClientRect();
              const inside =
                ext.clientX >= rect.left &&
                ext.clientX <= rect.right &&
                ext.clientY >= rect.top &&
                ext.clientY <= rect.bottom;
              if (inside) {
                const piece = currentRoom.pieces.find((p) => p.id === ext.pieceId);
                if (piece) {
                  const yBias = ext.pointerType === "touch" ? TOUCH_DRAG_OFFSET_Y : 0;
                  const wp = screenToWorld(
                    cam,
                    ext.clientX - rect.left,
                    ext.clientY - rect.top - yBias
                  );
                  const wx = wp.x - pw / 2;
                  const wy = wp.y - ph / 2;
                  const nearSnap = drawSnapHint(piece, wx, wy, piece.rotation);
                  drawPieceSprite(piece, wx, wy, piece.rotation, {
                    lifted: true,
                    highlightColor: nearSnap ? "#10b981" : "#38bdf8",
                  });
                }
              }
            }

            // 9. Draw Realtime Board Pings (concentric radar ripples)
            for (const ping of pingsRef.current) {
              const age = now - ping.createdAt;
              if (age > 3200) continue;
              const t = (age % 1100) / 1100;
              const fade = Math.max(0, 1 - age / 3200);
              const radius = (14 + t * 54) / cam.scale;

              ctx.save();
              ctx.globalAlpha = (1 - t) * fade;
              ctx.strokeStyle = ping.color;
              ctx.lineWidth = 3 / cam.scale;
              ctx.beginPath();
              ctx.arc(ping.x, ping.y, radius, 0, Math.PI * 2);
              ctx.stroke();

              ctx.globalAlpha = fade;
              ctx.fillStyle = ping.color;
              ctx.beginPath();
              ctx.arc(ping.x, ping.y, 5 / cam.scale, 0, Math.PI * 2);
              ctx.fill();

              const fontSize = 11 / cam.scale;
              ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
              ctx.textAlign = "center";
              ctx.fillText(ping.playerName, ping.x, ping.y - 12 / cam.scale);
              ctx.restore();
            }

            ctx.restore();
          }
        }
        rafId = requestAnimationFrame(draw);
      };

      rafId = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(rafId);
    }, [myPlayerId, selectedPieceId]);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const el = containerRef.current;
      if (!el) return;
      el.focus?.();
      e.currentTarget.setPointerCapture(e.pointerId);

      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      pointersRef.current.set(e.pointerId, { x: sx, y: sy });

      // 2-finger pinch zoom & pan transition
      if (pointersRef.current.size === 2) {
        // Cancel single-finger pan or drag cleanly
        panRef.current = null;
        if (localDragRef.current) {
          const canceled = localDragRef.current;
          localDragRef.current = null;
          void onSendAction({ type: "release", piece_id: canceled.pieceId });
        }
        const pts = Array.from(pointersRef.current.values());
        pinchRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2,
        };
        return;
      }

      const worldPt = screenToWorld(cameraRef.current, sx, sy);

      // Alt+Click or Ping Mode sends board radar ping
      if (e.altKey || pingMode) {
        setPingMode(false);
        sound.playPing();
        void onSendAction({ type: "ping", x: worldPt.x, y: worldPt.y });
        return;
      }

      // Middle click, Space held, or Pan tool mode -> Pan camera
      if (e.button === 1 || spaceHeldRef.current || panToolMode) {
        panRef.current = { pointerId: e.pointerId, lastX: sx, lastY: sy };
        return;
      }

      // Right-click on piece when rotation enabled -> rotate!
      if (e.button === 2) {
        if (roomRef.current.settings.allow_rotation) {
          const hit = findTopBoardPiece(worldPt.x, worldPt.y);
          if (hit) {
            const nextRot = ((hit.rotation + 90) % 360) as 0 | 90 | 180 | 270;
            sound.playGrab();
            void onSendAction({ type: "rotate", piece_id: hit.id, rotation: nextRot });
          }
        }
        return;
      }

      // Left click / Touch: check if pointer hits a loose board piece
      const hitPiece = findTopBoardPiece(worldPt.x, worldPt.y);
      if (hitPiece) {
        setSelectedPieceId(hitPiece.id);
        const yBiasWorld =
          e.pointerType === "touch"
            ? TOUCH_DRAG_OFFSET_Y / cameraRef.current.scale
            : 0;
        const offsetX = worldPt.x - hitPiece.x;
        const offsetY = worldPt.y - hitPiece.y;

        localDragRef.current = {
          pieceId: hitPiece.id,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          offsetX,
          offsetY,
          worldX: worldPt.x - offsetX,
          worldY: worldPt.y - offsetY - yBiasWorld,
          rotation: hitPiece.rotation,
          lastMoveSentAt: 0,
          lastSentX: hitPiece.x,
          lastSentY: hitPiece.y,
          clientX: e.clientX,
          clientY: e.clientY,
        };
        sound.playGrab();
        void onSendAction({ type: "grab", piece_id: hitPiece.id });
      } else {
        setSelectedPieceId(null);
        panRef.current = { pointerId: e.pointerId, lastX: sx, lastY: sy };
      }
    };

    const findTopBoardPiece = (worldX: number, worldY: number): PieceState | null => {
      const currentRoom = roomRef.current;
      const cache = spriteCacheRef.current;
      if (!cache) return null;

      // Iterate in reverse so most recently placed / top piece wins
      for (let i = currentRoom.pieces.length - 1; i >= 0; i--) {
        const piece = currentRoom.pieces[i];
        if (piece.zone !== "board") continue;
        if (piece.locked_by && piece.locked_by !== myPlayerId) continue;
        const sprite = cache.sprites.get(piece.id);
        if (!sprite) continue;
        if (
          hitTestPiece(
            piece,
            sprite,
            worldX,
            worldY,
            currentRoom.piece_width,
            currentRoom.piece_height
          )
        ) {
          return piece;
        }
      }
      return null;
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { x: sx, y: sy });
      }

      // 2-finger pinch zoom + pan
      if (pointersRef.current.size === 2 && pinchRef.current) {
        const pts = Array.from(pointersRef.current.values());
        const newDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const newMidX = (pts[0].x + pts[1].x) / 2;
        const newMidY = (pts[0].y + pts[1].y) / 2;

        const scaleFactor = newDist / Math.max(10, pinchRef.current.dist);
        const panDx = newMidX - pinchRef.current.midX;
        const panDy = newMidY - pinchRef.current.midY;

        userAdjustedCameraRef.current = true;
        setCamera((prev) => {
          const panned = panCamera(prev, panDx, panDy);
          const zoomed = zoomAtPoint(
            panned,
            panned.scale * scaleFactor,
            newMidX,
            newMidY
          );
          cameraRef.current = zoomed;
          return zoomed;
        });

        pinchRef.current = { dist: newDist, midX: newMidX, midY: newMidY };
        return;
      }

      // Camera Panning
      if (panRef.current && panRef.current.pointerId === e.pointerId) {
        const dx = sx - panRef.current.lastX;
        const dy = sy - panRef.current.lastY;
        panRef.current.lastX = sx;
        panRef.current.lastY = sy;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          userAdjustedCameraRef.current = true;
        }
        setCamera((prev) => {
          const next = panCamera(prev, dx, dy);
          cameraRef.current = next;
          return next;
        });
        return;
      }

      // Dragging board piece
      const drag = localDragRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        const worldPt = screenToWorld(cameraRef.current, sx, sy);
        const yBiasWorld =
          drag.pointerType === "touch"
            ? TOUCH_DRAG_OFFSET_Y / cameraRef.current.scale
            : 0;
        drag.worldX = worldPt.x - drag.offsetX;
        drag.worldY = worldPt.y - drag.offsetY - yBiasWorld;
        drag.clientX = e.clientX;
        drag.clientY = e.clientY;

        // Check if dragging back over Sisi Acak tray to highlight return-to-tray
        const overEl = document.elementFromPoint(e.clientX, e.clientY);
        const overTray = Boolean(overEl?.closest("[data-tray-zone='true']"));
        onTrayHighlightChange(overTray);

        // Throttled SSE move broadcast (~85 ms)
        const now = Date.now();
        const movedDist = Math.hypot(
          drag.worldX - drag.lastSentX,
          drag.worldY - drag.lastSentY
        );
        if (now - drag.lastMoveSentAt >= 85 && movedDist >= 3) {
          drag.lastMoveSentAt = now;
          drag.lastSentX = drag.worldX;
          drag.lastSentY = drag.worldY;
          void onSendAction({
            type: "move",
            piece_id: drag.pieceId,
            x: drag.worldX,
            y: drag.worldY,
            zone: "board",
            rotation: drag.rotation,
          });
        }
      }
    };

    const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size < 2) {
        pinchRef.current = null;
      }

      if (panRef.current && panRef.current.pointerId === e.pointerId) {
        panRef.current = null;
      }

      const drag = localDragRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        localDragRef.current = null;
        onTrayHighlightChange(false);

        const overEl = document.elementFromPoint(e.clientX, e.clientY);
        const overTray = Boolean(overEl?.closest("[data-tray-zone='true']"));

        void onSendAction({
          type: "drop",
          piece_id: drag.pieceId,
          x: drag.worldX,
          y: drag.worldY,
          zone: overTray ? "tray" : "board",
          rotation: drag.rotation,
        }).then((res) => {
          if (res && !res.snapped) {
            sound.playDrop();
          }
        });
      }
    };

    const zoomBy = (factor: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      userAdjustedCameraRef.current = true;
      setCamera((prev) => {
        const next = zoomAtPoint(
          prev,
          prev.scale * factor,
          rect.width / 2,
          rect.height / 2
        );
        cameraRef.current = next;
        return next;
      });
    };

    const zoomPct = Math.round(camera.scale * 100);

    return (
      <div
        ref={containerRef}
        tabIndex={-1}
        className="relative flex-1 overflow-hidden bg-[#090e1a] outline-none"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
          onContextMenu={(e) => e.preventDefault()}
          className={`puzzle-canvas block h-full w-full ${
            pingMode
              ? "cursor-crosshair"
              : panToolMode
                ? "cursor-grab active:cursor-grabbing"
                : "cursor-default"
          }`}
        />

        {/* Ping Mode Hint */}
        {pingMode && (
          <div className="pointer-events-none absolute top-3 left-3">
            <span className="animate-pulse rounded-lg border border-amber-400/60 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-200 backdrop-blur-md">
              Ketuk papan untuk tandai lokasi
            </span>
          </div>
        )}

        {/* Top-Right Visual Aid Controls */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          {room.settings.ghost_preview_allowed && (
            <button
              type="button"
              onClick={() => setGhostLevel((v) => (v + 1) % 3)}
              title="Ubah transparansi bayangan gambar panduan"
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                ghostLevel > 0
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                  : "border-slate-700/80 bg-slate-900/85 text-slate-400 hover:text-white"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {["0%", "18%", "36%"][ghostLevel]}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            title="Tampilkan/Sembunyikan garis bantu kotak"
            className={`rounded-xl border p-1.5 backdrop-blur-md transition ${
              showGrid
                ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                : "border-slate-700/80 bg-slate-900/85 text-slate-400 hover:text-white"
            }`}
          >
            <Grid className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowPeek((v) => !v)}
            title="Intip gambar asli utuh"
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
              showPeek
                ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                : "border-slate-700/80 bg-slate-900/85 text-slate-300 hover:text-white"
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Gambar</span>
          </button>
        </div>

        {/* Floating Peek Original Image Card */}
        {showPeek && (
          <div className="animate-pop-in absolute top-14 right-3 z-20 w-52 overflow-hidden rounded-xl border border-slate-700 bg-slate-900/95 shadow-2xl sm:w-72">
            <div className="flex items-center justify-between border-b border-slate-800 px-2.5 py-1.5">
              <span className="text-[11px] font-bold text-slate-300">
                Referensi Gambar Asli
              </span>
              <button
                type="button"
                onClick={() => setShowPeek(false)}
                className="rounded p-0.5 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <img
              src={apiUrl(room.image_url)}
              alt="Referensi puzzle"
              className="max-h-48 w-full object-contain bg-slate-950 p-1.5"
            />
          </div>
        )}

        {/* Bottom-Left Quick Emotes + Ping + Pan/Rotate Tools */}
        <div className="absolute bottom-3 left-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPanToolMode((v) => !v)}
            title="Mode Geser Papan (atau drag area kosong / Space+Drag)"
            className={`rounded-xl border p-2 backdrop-blur-md transition ${
              panToolMode
                ? "border-sky-400 bg-sky-500/25 text-sky-200"
                : "border-slate-700/80 bg-slate-900/85 text-slate-300 hover:text-white"
            }`}
          >
            <Hand className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setPingMode((v) => !v)}
            title="Ping lokasi di papan untuk teman (atau Alt + Klik)"
            className={`rounded-xl border p-2 backdrop-blur-md transition ${
              pingMode
                ? "border-amber-400 bg-amber-500/25 text-amber-200"
                : "border-slate-700/80 bg-slate-900/85 text-slate-300 hover:text-white"
            }`}
          >
            <Radar className="h-4 w-4" />
          </button>

          {room.settings.allow_rotation && (
            <button
              type="button"
              onClick={() => void rotateCurrentPiece()}
              title="Putar kepingan terpilih 90° (shortcut: R / klik kanan)"
              className="flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-2 text-xs font-bold text-amber-200 backdrop-blur-md hover:bg-amber-500/25"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Putar 90°</span>
            </button>
          )}

          <div className="hidden items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/85 px-1.5 py-1 backdrop-blur-md sm:flex">
            {QUICK_EMOTES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => void onSendAction({ type: "emote", emoji })}
                className="rounded-lg px-1.5 py-0.5 text-sm transition hover:scale-125 hover:bg-slate-800"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        {/* Bottom-Right Zoom In / Zoom Out / Reset Fit HUD */}
        <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-900/90 p-1 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.25)}
            title="Zoom Out (-)"
            className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[46px] text-center font-mono text-xs font-bold text-slate-200">
            {zoomPct}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            title="Zoom In (+)"
            className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-slate-700" />
          <button
            type="button"
            onClick={fitBoard}
            title="Paskan papan ke layar (shortcut: 0)"
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-slate-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Fit</span>
          </button>
        </div>

        {/* Unused helper import silence guard */}
        <span className="hidden">{worldToScreen(camera, 0, 0).x}</span>
      </div>
    );
  }
);

PuzzleBoard.displayName = "PuzzleBoard";
