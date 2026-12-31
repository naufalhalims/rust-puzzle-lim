pub mod actions;
pub mod rooms;
pub mod sse;

use std::sync::Arc;

use axum::extract::DefaultBodyLimit;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::json;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

use crate::state::AppState;

pub fn build_router(state: Arc<AppState>) -> Router {
    let upload_limit = state.config.max_upload_bytes;
    let static_dir = state.config.static_dir.clone();

    let api = Router::new()
        .route("/health", get(health))
        .route("/api/presets", get(rooms::get_presets))
        .route("/api/presets/{id}/image", get(rooms::get_preset_image))
        .route(
            "/api/rooms",
            post(rooms::create_room).layer(DefaultBodyLimit::max(upload_limit)),
        )
        .route("/api/rooms/{code}/join", post(rooms::join_room))
        .route("/api/rooms/{code}/state", get(rooms::get_room_state))
        .route("/api/rooms/{code}/image", get(rooms::get_room_image))
        .route("/api/rooms/{code}/action", post(actions::handle_action))
        .route("/api/rooms/{code}/host", post(rooms::handle_host_action))
        .route(
            "/api/rooms/{code}/host/upload",
            post(rooms::host_upload_new_puzzle).layer(DefaultBodyLimit::max(upload_limit)),
        )
        .route("/api/rooms/{code}/events", get(sse::room_events))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state);

    if static_dir.exists() {
        let index_file = static_dir.join("index.html");
        let serve = ServeDir::new(&static_dir).not_found_service(ServeFile::new(index_file));
        api.fallback_service(serve)
    } else {
        api.fallback(|| async {
            (
                StatusCode::OK,
                "Mabar Puzzle Rust API is running. Build frontend with `npm run build:web` to serve UI.",
            )
        })
    }
}

async fn health(
    axum::extract::State(state): axum::extract::State<Arc<AppState>>,
) -> Json<serde_json::Value> {
    Json(json!({
        "ok": true,
        "service": "mabar-puzzle-server",
        "rooms": state.rooms.len(),
        "uptime_secs": state.started_at.elapsed().as_secs(),
    }))
}
