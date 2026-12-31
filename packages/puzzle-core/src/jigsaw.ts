import type { PieceEdges } from "./types";

export type PathCommand =
  | { op: "M"; x: number; y: number }
  | { op: "L"; x: number; y: number }
  | {
      op: "C";
      cp1x: number;
      cp1y: number;
      cp2x: number;
      cp2y: number;
      x: number;
      y: number;
    }
  | { op: "Z" };

export const TAB_DEPTH_RATIO = 0.23;

/**
 * Margin around a piece's base cell rectangle needed to hold protruding jigsaw tabs.
 */
export function getPieceTabMargin(pieceWidth: number, pieceHeight: number): number {
  return Math.ceil(Math.min(pieceWidth, pieceHeight) * (TAB_DEPTH_RATIO + 0.06));
}

/**
 * Builds a C1-smooth, perfectly symmetric classic interlocking jigsaw path
 * in local coordinates where the piece cell occupies [0..w, 0..h].
 * Adjacent pieces with opposite edge signs (+1 vs -1) trace the exact same curve.
 */
export function buildJigsawPathCommands(
  w: number,
  h: number,
  edges: PieceEdges,
  offsetX = 0,
  offsetY = 0
): PathCommand[] {
  const tabDepth = Math.min(w, h) * TAB_DEPTH_RATIO;
  const cmds: PathCommand[] = [{ op: "M", x: offsetX, y: offsetY }];

  const addEdge = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    nx: number,
    ny: number,
    sign: -1 | 0 | 1
  ) => {
    if (sign === 0) {
      cmds.push({ op: "L", x: offsetX + x1, y: offsetY + y1 });
      return;
    }
    const dx = x1 - x0;
    const dy = y1 - y0;
    const s = sign * tabDepth;

    const pt = (t: number, d: number): [number, number] => [
      offsetX + x0 + dx * t + nx * d * s,
      offsetY + y0 + dy * t + ny * d * s,
    ];

    // 4-segment C1-smooth classic jigsaw tab, mirror-symmetric around t = 0.5
    const [c1x, c1y] = pt(0.2, 0.0);
    const [c2x, c2y] = pt(0.38, -0.14);
    const [p1x, p1y] = pt(0.38, 0.16);
    cmds.push({ op: "C", cp1x: c1x, cp1y: c1y, cp2x: c2x, cp2y: c2y, x: p1x, y: p1y });

    const [c3x, c3y] = pt(0.38, 0.46);
    const [c4x, c4y] = pt(0.24, 1.0);
    const [p2x, p2y] = pt(0.5, 1.0);
    cmds.push({ op: "C", cp1x: c3x, cp1y: c3y, cp2x: c4x, cp2y: c4y, x: p2x, y: p2y });

    const [c5x, c5y] = pt(0.76, 1.0);
    const [c6x, c6y] = pt(0.62, 0.46);
    const [p3x, p3y] = pt(0.62, 0.16);
    cmds.push({ op: "C", cp1x: c5x, cp1y: c5y, cp2x: c6x, cp2y: c6y, x: p3x, y: p3y });

    const [c7x, c7y] = pt(0.62, -0.14);
    const [c8x, c8y] = pt(0.8, 0.0);
    const [p4x, p4y] = pt(1.0, 0.0);
    cmds.push({ op: "C", cp1x: c7x, cp1y: c7y, cp2x: c8x, cp2y: c8y, x: p4x, y: p4y });
  };

  // Clockwise: Top (normal up), Right (normal right), Bottom (normal down), Left (normal left)
  addEdge(0, 0, w, 0, 0, -1, edges.top);
  addEdge(w, 0, w, h, 1, 0, edges.right);
  addEdge(w, h, 0, h, 0, 1, edges.bottom);
  addEdge(0, h, 0, 0, -1, 0, edges.left);

  cmds.push({ op: "Z" });
  return cmds;
}

/**
 * Replays PathCommands onto any Canvas2D-compatible path receiver (DOM Canvas, OffscreenCanvas, etc.)
 */
export function tracePathCommands(
  ctx: {
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    bezierCurveTo(
      cp1x: number,
      cp1y: number,
      cp2x: number,
      cp2y: number,
      x: number,
      y: number
    ): void;
    closePath(): void;
  },
  commands: PathCommand[]
): void {
  ctx.beginPath();
  for (const cmd of commands) {
    switch (cmd.op) {
      case "M":
        ctx.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        ctx.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        ctx.bezierCurveTo(cmd.cp1x, cmd.cp1y, cmd.cp2x, cmd.cp2y, cmd.x, cmd.y);
        break;
      case "Z":
        ctx.closePath();
        break;
    }
  }
}

/**
 * Converts PathCommands into an SVG `d` string (usable in SVG DOM or React Native Skia).
 */
export function pathCommandsToSvgD(commands: PathCommand[]): string {
  return commands
    .map((cmd) => {
      switch (cmd.op) {
        case "M":
          return `M ${cmd.x.toFixed(2)} ${cmd.y.toFixed(2)}`;
        case "L":
          return `L ${cmd.x.toFixed(2)} ${cmd.y.toFixed(2)}`;
        case "C":
          return `C ${cmd.cp1x.toFixed(2)} ${cmd.cp1y.toFixed(2)}, ${cmd.cp2x.toFixed(2)} ${cmd.cp2y.toFixed(2)}, ${cmd.x.toFixed(2)} ${cmd.y.toFixed(2)}`;
        case "Z":
          return "Z";
      }
    })
    .join(" ");
}
