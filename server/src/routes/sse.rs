use std::convert::Infallible;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::IntoResponse;
use axum::Json;
use futures_util::Stream;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::broadcast;
use tokio_stream::wrappers::errors::BroadcastStreamRecvError;
use tokio_stream::wrappers::BroadcastStream;

use crate::models::{ServerPlayer, SseMessage};
use crate::state::{now_ms, AppState};

#[derive(Debug, Deserialize)]
pub struct SseQuery {
    pub token: String,
}

struct DisconnectGuard {
    state: Arc<AppState>,
    room_code: String,
    player_id: String,
}

impl Drop for DisconnectGuard {
    fn drop(&mut self) {
        let state = Arc::clone(&self.state);
        let code = self.room_code.clone();
        let player_id = self.player_id.clone();

        tokio::spawn(async move {
            let Some(room_arc) = state.rooms.get(&code).map(|r| Arc::clone(r.value())) else {
                return;
            };
            let mut room = room_arc.write().await;
            let now = now_ms();
            let Some(idx) = room.players.iter().position(|p| p.id == player_id) else {
                return;
            };

            room.players[idx].active_streams = room.players[idx].active_streams.saturating_sub(1);
            if room.players[idx].active_streams == 0 {
                room.players[idx].connected = false;
                room.players[idx].disconnected_at = Some(now);
                let player_name = room.players[idx].name.clone();

                let released = room.release_locks_for_player(&player_id);
                if !released.is_empty() {
                    room.bump_and_emit(
                        "piece_released",
                        json!({ "piece_ids": released, "reason": "player_disconnected" }),
                    );
                }

                let host_id = room.host_id.clone();
                let players_pub: Vec<_> =
                    room.players.iter().map(ServerPlayer::to_public).collect();
                room.bump_and_emit(
                    "player_presence",
                    json!({
                        "kind": "disconnected",
                        "player_id": player_id,
                        "player_name": player_name,
                        "host_id": host_id,
                        "players": players_pub,
                    }),
                );
            }
        });
    }
}

struct RoomSseStream {
    initial: Option<Result<Event, Infallible>>,
    rx: BroadcastStream<SseMessage>,
    _guard: DisconnectGuard,
}

impl Stream for RoomSseStream {
    type Item = Result<Event, Infallible>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        if let Some(first) = self.initial.take() {
            return Poll::Ready(Some(first));
        }

        loop {
            match Pin::new(&mut self.rx).poll_next(cx) {
                Poll::Ready(Some(Ok(msg))) => {
                    let payload = json!({
                        "version": msg.version,
                        "data": msg.data,
                    })
                    .to_string();
                    let event = Event::default()
                        .id(msg.version.to_string())
                        .event(msg.event)
                        .data(payload);
                    return Poll::Ready(Some(Ok(event)));
                }
                Poll::Ready(Some(Err(BroadcastStreamRecvError::Lagged(skipped)))) => {
                    let payload = json!({ "skipped": skipped }).to_string();
                    let event = Event::default().event("resync_required").data(payload);
                    return Poll::Ready(Some(Ok(event)));
                }
                Poll::Ready(None) => return Poll::Ready(None),
                Poll::Pending => return Poll::Pending,
            }
        }
    }
}

pub async fn room_events(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
    Query(query): Query<SseQuery>,
) -> impl IntoResponse {
    let code = raw_code.trim().to_uppercase();
    let Some(room_arc) = state.rooms.get(&code).map(|r| Arc::clone(r.value())) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "Room tidak ditemukan." })),
        )
            .into_response();
    };

    let (snapshot_event, rx, player_id) = {
        let mut room = room_arc.write().await;
        let Some(idx) = room.find_player_by_token(&query.token) else {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "ok": false, "error": "Token sesi tidak valid." })),
            )
                .into_response();
        };

        let was_offline = !room.players[idx].connected;
        room.players[idx].active_streams += 1;
        room.players[idx].connected = true;
        room.players[idx].disconnected_at = None;
        room.players[idx].last_seen_at = now_ms();
        room.empty_since = None;

        let player_id = room.players[idx].id.clone();
        let player_name = room.players[idx].name.clone();

        if was_offline {
            let host_id = room.host_id.clone();
            let players_pub: Vec<_> = room.players.iter().map(ServerPlayer::to_public).collect();
            room.bump_and_emit(
                "player_presence",
                json!({
                    "kind": "reconnected",
                    "player_id": player_id,
                    "player_name": player_name,
                    "host_id": host_id,
                    "players": players_pub,
                }),
            );
        }

        // Subscribe BEFORE releasing write lock so no event is missed between snapshot and stream
        let rx: broadcast::Receiver<SseMessage> = room.tx.subscribe();
        let snap = room.snapshot();
        let payload = json!({
            "version": snap.version,
            "data": { "state": snap },
        })
        .to_string();

        let event = Event::default()
            .id(snap.version.to_string())
            .event("snapshot")
            .data(payload);

        (event, rx, player_id)
    };

    let stream = RoomSseStream {
        initial: Some(Ok(snapshot_event)),
        rx: BroadcastStream::new(rx),
        _guard: DisconnectGuard {
            state,
            room_code: code,
            player_id,
        },
    };

    let sse = Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    );

    let mut resp = sse.into_response();
    resp.headers_mut().insert(
        "X-Accel-Buffering",
        axum::http::HeaderValue::from_static("no"),
    );
    resp
}
