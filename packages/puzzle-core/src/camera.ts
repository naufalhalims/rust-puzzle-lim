export interface CameraState {
  x: number;
  y: number;
  scale: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4.0;

export function clampScale(scale: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
}

export function screenToWorld(
  cam: CameraState,
  screenX: number,
  screenY: number
): { x: number; y: number } {
  return {
    x: (screenX - cam.x) / cam.scale,
    y: (screenY - cam.y) / cam.scale,
  };
}

export function worldToScreen(
  cam: CameraState,
  worldX: number,
  worldY: number
): { x: number; y: number } {
  return {
    x: worldX * cam.scale + cam.x,
    y: worldY * cam.scale + cam.y,
  };
}

/**
 * Zooms smoothly while keeping the world point beneath (anchorX, anchorY) stationary.
 */
export function zoomAtPoint(
  cam: CameraState,
  targetScale: number,
  anchorX: number,
  anchorY: number
): CameraState {
  const nextScale = clampScale(targetScale);
  const worldBefore = screenToWorld(cam, anchorX, anchorY);
  return {
    scale: nextScale,
    x: anchorX - worldBefore.x * nextScale,
    y: anchorY - worldBefore.y * nextScale,
  };
}

export function panCamera(cam: CameraState, dx: number, dy: number): CameraState {
  return {
    ...cam,
    x: cam.x + dx,
    y: cam.y + dy,
  };
}

export interface FitViewportOptions {
  padding?: number;
  paddingX?: number;
  paddingTop?: number;
  paddingBottom?: number;
  maxScale?: number;
}

/**
 * Fits the puzzle board cleanly inside the viewport, maximizing usable board area.
 */
export function fitBoardToViewport(
  boardW: number,
  boardH: number,
  viewW: number,
  viewH: number,
  paddingOrOpts: number | FitViewportOptions = 16
): CameraState {
  if (viewW <= 0 || viewH <= 0 || boardW <= 0 || boardH <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }

  const opts: FitViewportOptions =
    typeof paddingOrOpts === "number" ? { padding: paddingOrOpts } : paddingOrOpts;

  const basePad = opts.padding ?? 16;
  const padX = opts.paddingX ?? basePad;
  const padTop = opts.paddingTop ?? basePad;
  const padBottom = opts.paddingBottom ?? basePad;
  const maxScale = opts.maxScale ?? 2.5;

  const availW = Math.max(80, viewW - padX * 2);
  const availH = Math.max(80, viewH - padTop - padBottom);
  const scale = clampScale(Math.min(availW / boardW, availH / boardH, maxScale));
  const x = padX + (availW - boardW * scale) / 2;
  const y = padTop + (availH - boardH * scale) / 2;
  return { x, y, scale };
}
