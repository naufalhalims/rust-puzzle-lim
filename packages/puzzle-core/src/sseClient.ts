export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { data: string }) => void): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type EventSourceFactory = (url: string) => EventSourceLike;

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "closed";

export interface RealtimeClientOptions {
  baseUrl?: string;
  roomCode: string;
  token: string;
  createEventSource?: EventSourceFactory;
  onEvent: (eventName: string, version: number, data: Record<string, unknown>) => void;
  onResyncNeeded: () => void;
  onStatusChange: (status: ConnectionStatus) => void;
}

const STREAM_EVENTS = [
  "snapshot",
  "piece_locked",
  "piece_moved",
  "piece_placed",
  "piece_snapped",
  "piece_released",
  "player_presence",
  "social_event",
  "puzzle_completed",
  "room_reset",
];

/**
 * Resilient SSE client supporting browser EventSource or pluggable React Native adapter.
 */
export class RoomRealtimeClient {
  private es: EventSourceLike | null = null;
  private closed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private opts: RealtimeClientOptions;

  constructor(opts: RealtimeClientOptions) {
    this.opts = opts;
  }

  public connect(): void {
    if (this.closed) return;
    this.cleanupSource();
    this.opts.onStatusChange(this.retryAttempt === 0 ? "connecting" : "reconnecting");

    const base = this.opts.baseUrl ?? "";
    const url = `${base}/api/rooms/${encodeURIComponent(this.opts.roomCode)}/events?token=${encodeURIComponent(this.opts.token)}`;

    const factory: EventSourceFactory =
      this.opts.createEventSource ??
      ((u) => new EventSource(u) as unknown as EventSourceLike);

    const es = factory(url);
    this.es = es;

    es.onopen = () => {
      if (this.closed) return;
      const wasReconnect = this.retryAttempt > 0;
      this.retryAttempt = 0;
      this.opts.onStatusChange("connected");
      if (wasReconnect) {
        this.opts.onResyncNeeded();
      }
    };

    for (const eventName of STREAM_EVENTS) {
      es.addEventListener(eventName, (ev) => {
        if (this.closed) return;
        try {
          const parsed = JSON.parse(ev.data) as {
            version?: number;
            data?: Record<string, unknown>;
          };
          this.opts.onEvent(eventName, Number(parsed.version ?? 0), parsed.data ?? {});
        } catch {
          // Ignore malformed frame
        }
      });
    }

    es.addEventListener("resync_required", () => {
      if (!this.closed) {
        this.opts.onResyncNeeded();
      }
    });

    es.onerror = () => {
      if (this.closed) return;
      this.cleanupSource();
      this.opts.onStatusChange("reconnecting");
      const delay = Math.min(8000, 700 * Math.pow(1.6, this.retryAttempt));
      this.retryAttempt += 1;
      this.reconnectTimer = setTimeout(() => {
        if (!this.closed) {
          this.connect();
        }
      }, delay);
    };
  }

  public close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupSource();
    this.opts.onStatusChange("closed");
  }

  private cleanupSource(): void {
    if (this.es) {
      this.es.onopen = null;
      this.es.onerror = null;
      this.es.close();
      this.es = null;
    }
  }
}
