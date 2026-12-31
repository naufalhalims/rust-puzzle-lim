use std::sync::Arc;

use axum::extract::{Multipart, Path, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use serde_json::json;
use uuid::Uuid;

use crate::models::{
    HostAction, HostEnvelope, JoinRoomRequest, JoinRoomResponse, RoomPhase, RoomSettings,
    ServerPlayer,
};
use crate::puzzle_gen::{generate_jigsaw_pieces, list_presets, process_uploaded_image};
use crate::state::{now_ms, sanitize_name, validate_grid, AppState};

fn err_json(status: StatusCode, msg: impl Into<String>) -> (StatusCode, Json<serde_json::Value>) {
    (status, Json(json!({ "ok": false, "error": msg.into() })))
}

pub async fn get_presets() -> Json<serde_json::Value> {
    Json(json!({ "ok": true, "presets": list_presets() }))
}

pub async fn get_preset_image(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.get_or_generate_preset(&id) {
        Ok(img) => {
            let mut headers = HeaderMap::new();
            headers.insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static(img.content_type),
            );
            headers.insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=86400"),
            );
            (StatusCode::OK, headers, img.bytes).into_response()
        }
        Err(msg) => err_json(StatusCode::NOT_FOUND, msg).into_response(),
    }
}

pub async fn create_room(
    State(state): State<Arc<AppState>>,
    mut multipart: Multipart,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let mut host_name = String::new();
    let mut cols: u32 = 6;
    let mut rows: u32 = 4;
    let mut allow_rotation = false;
    let mut ghost_preview_allowed = true;
    let mut preset_id: Option<String> = None;
    let mut uploaded_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| err_json(StatusCode::BAD_REQUEST, format!("Multipart tidak valid: {e}")))?
    {
        let field_name = field.name().unwrap_or_default().to_string();
        match field_name.as_str() {
            "name" | "nickname" => {
                host_name = field.text().await.unwrap_or_default();
            }
            "cols" => {
                if let Ok(v) = field.text().await.unwrap_or_default().parse::<u32>() {
                    cols = v;
                }
            }
            "rows" => {
                if let Ok(v) = field.text().await.unwrap_or_default().parse::<u32>() {
                    rows = v;
                }
            }
            "allow_rotation" => {
                let t = field.text().await.unwrap_or_default().to_lowercase();
                allow_rotation = matches!(t.as_str(), "true" | "1" | "yes" | "on");
            }
            "ghost_preview_allowed" => {
                let t = field.text().await.unwrap_or_default().to_lowercase();
                ghost_preview_allowed = !matches!(t.as_str(), "false" | "0" | "no" | "off");
            }
            "preset_id" => {
                let t = field.text().await.unwrap_or_default().trim().to_string();
                if !t.is_empty() {
                    preset_id = Some(t);
                }
            }
            "image" => {
                let data = field
                    .bytes()
                    .await
                    .map_err(|e| err_json(StatusCode::BAD_REQUEST, format!("Gagal membaca file: {e}")))?;
                if !data.is_empty() {
                    if data.len() > state.config.max_upload_bytes {
                        return Err(err_json(
                            StatusCode::PAYLOAD_TOO_LARGE,
                            "Ukuran gambar terlalu besar (maksimal 12 MB).",
                        ));
                    }
                    uploaded_bytes = Some(data.to_vec());
                }
            }
            _ => {}
        }
    }

    let (cols, rows) =
        validate_grid(cols, rows).map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;

    let processed = if let Some(raw) = uploaded_bytes {
        preset_id = None;
        let max_dim = state.config.max_image_dim;
        let world_max = state.config.world_max_dim;
        tokio::task::spawn_blocking(move || process_uploaded_image(&raw, max_dim, world_max))
            .await
            .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memproses gambar."))?
            .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?
    } else {
        let chosen = preset_id
            .clone()
            .unwrap_or_else(|| "sunset-archipelago".to_string());
        preset_id = Some(chosen.clone());
        state
            .get_or_generate_preset(&chosen)
            .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?
    };

    let settings = RoomSettings {
        cols,
        rows,
        allow_rotation,
        ghost_preview_allowed,
        preset_id,
    };

    let (code, player_id, token, snapshot) = state
        .create_room(host_name, processed, settings)
        .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;

    Ok(Json(json!({
        "ok": true,
        "room_code": code,
        "player_id": player_id,
        "token": token,
        "state": snapshot,
    })))
}

pub async fn join_room(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
    Json(req): Json<JoinRoomRequest>,
) -> Result<Json<JoinRoomResponse>, (StatusCode, Json<serde_json::Value>)> {
    let code = raw_code.trim().to_uppercase();
    let room_arc = state
        .rooms
        .get(&code)
        .map(|r| Arc::clone(r.value()))
        .ok_or_else(|| {
            err_json(
                StatusCode::NOT_FOUND,
                "Room tidak ditemukan atau sudah berakhir.",
            )
        })?;

    let mut room = room_arc.write().await;
    let now = now_ms();

    // 1. Reconnect via existing session token
    if let Some(ref token) = req.token {
        if let Some(idx) = room.find_player_by_token(token) {
            if let Some(ref new_name) = req.name {
                if !new_name.trim().is_empty() {
                    let clean = sanitize_name(new_name)
                        .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;
                    if room.name_taken(&clean, Some(token)) {
                        return Err(err_json(
                            StatusCode::CONFLICT,
                            "Nickname sudah dipakai pemain lain di room ini.",
                        ));
                    }
                    room.players[idx].name = clean;
                }
            }
            room.players[idx].connected = true;
            room.players[idx].disconnected_at = None;
            room.players[idx].last_seen_at = now;
            room.empty_since = None;

            let player_id = room.players[idx].id.clone();
            let player_name = room.players[idx].name.clone();
            let player_token = room.players[idx].token.clone();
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

            return Ok(Json(JoinRoomResponse {
                ok: true,
                room_code: code,
                player_id,
                token: player_token,
                reconnected: true,
                state: room.snapshot(),
            }));
        }
    }

    // 2. New player join
    if room.players.len() >= 16 {
        return Err(err_json(
            StatusCode::CONFLICT,
            "Room sudah penuh (maksimal 16 pemain).",
        ));
    }

    let raw_name = req.name.unwrap_or_default();
    let clean_name = sanitize_name(&raw_name).map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;
    if room.name_taken(&clean_name, None) {
        return Err(err_json(
            StatusCode::CONFLICT,
            "Nickname sudah dipakai di room ini. Gunakan nama lain.",
        ));
    }

    let player_id = format!("p_{}", &Uuid::new_v4().simple().to_string()[..8]);
    let token = Uuid::new_v4().to_string();
    let color = room.next_color();

    let player = ServerPlayer {
        id: player_id.clone(),
        token: token.clone(),
        name: clean_name.clone(),
        color,
        connected: true,
        active_streams: 0,
        disconnected_at: None,
        score: 0,
        snapped_count: 0,
        streak: 0,
        best_streak: 0,
        attempts: 0,
        joined_at: now,
        last_seen_at: now,
    };

    room.players.push(player);
    room.empty_since = None;

    let host_id = room.host_id.clone();
    let players_pub: Vec<_> = room.players.iter().map(ServerPlayer::to_public).collect();
    room.bump_and_emit(
        "player_presence",
        json!({
            "kind": "joined",
            "player_id": player_id,
            "player_name": clean_name,
            "host_id": host_id,
            "players": players_pub,
        }),
    );

    Ok(Json(JoinRoomResponse {
        ok: true,
        room_code: code,
        player_id,
        token,
        reconnected: false,
        state: room.snapshot(),
    }))
}

pub async fn get_room_state(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let code = raw_code.trim().to_uppercase();
    let room_arc = state
        .rooms
        .get(&code)
        .map(|r| Arc::clone(r.value()))
        .ok_or_else(|| err_json(StatusCode::NOT_FOUND, "Room tidak ditemukan."))?;

    let room = room_arc.read().await;
    Ok(Json(json!({ "ok": true, "state": room.snapshot() })))
}

pub async fn get_room_image(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
) -> impl IntoResponse {
    let code = raw_code.trim().to_uppercase();
    let Some(room_arc) = state.rooms.get(&code).map(|r| Arc::clone(r.value())) else {
        return err_json(StatusCode::NOT_FOUND, "Room tidak ditemukan.").into_response();
    };
    let room = room_arc.read().await;
    let bytes = room.image.bytes.clone();
    let content_type = room.image.content_type;

    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=3600, immutable"),
    );
    (StatusCode::OK, headers, bytes).into_response()
}

pub async fn handle_host_action(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
    Json(env): Json<HostEnvelope>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let code = raw_code.trim().to_uppercase();
    let room_arc = state
        .rooms
        .get(&code)
        .map(|r| Arc::clone(r.value()))
        .ok_or_else(|| err_json(StatusCode::NOT_FOUND, "Room tidak ditemukan."))?;

    let mut room = room_arc.write().await;
    let player_idx = room
        .find_player_by_token(&env.token)
        .ok_or_else(|| err_json(StatusCode::UNAUTHORIZED, "Sesi tidak valid."))?;

    if room.players[player_idx].id != room.host_id {
        return Err(err_json(
            StatusCode::FORBIDDEN,
            "Hanya host yang dapat melakukan aksi ini.",
        ));
    }

    match env.action {
        HostAction::Kick { target_id } => {
            if target_id == room.host_id {
                return Err(err_json(
                    StatusCode::BAD_REQUEST,
                    "Host tidak dapat mengeluarkan diri sendiri.",
                ));
            }
            let Some(target_pos) = room.players.iter().position(|p| p.id == target_id) else {
                return Err(err_json(StatusCode::NOT_FOUND, "Pemain tidak ditemukan."));
            };
            let target_name = room.players[target_pos].name.clone();
            let released = room.release_locks_for_player(&target_id);
            if !released.is_empty() {
                room.bump_and_emit(
                    "piece_released",
                    json!({ "piece_ids": released, "reason": "player_kicked" }),
                );
            }
            room.players.remove(target_pos);
            let players_pub: Vec<_> = room.players.iter().map(ServerPlayer::to_public).collect();
            let host_id = room.host_id.clone();
            let version = room.bump_and_emit(
                "player_presence",
                json!({
                    "kind": "kicked",
                    "player_id": target_id,
                    "player_name": target_name,
                    "host_id": host_id,
                    "players": players_pub,
                }),
            );
            Ok(Json(json!({ "ok": true, "version": version })))
        }

        HostAction::UpdateSettings {
            ghost_preview_allowed,
        } => {
            if let Some(allow) = ghost_preview_allowed {
                room.settings.ghost_preview_allowed = allow;
            }
            let snap = room.snapshot();
            let version = room.bump_and_emit("room_reset", json!({ "state": snap }));
            Ok(Json(json!({ "ok": true, "version": version })))
        }

        HostAction::Restart {
            cols,
            rows,
            allow_rotation,
            ghost_preview_allowed,
            preset_id,
        } => {
            let new_cols = cols.unwrap_or(room.settings.cols);
            let new_rows = rows.unwrap_or(room.settings.rows);
            let (new_cols, new_rows) = validate_grid(new_cols, new_rows)
                .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;

            if let Some(pid) = preset_id {
                let img = state
                    .get_or_generate_preset(&pid)
                    .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;
                room.image = img;
                room.image_rev += 1;
                room.settings.preset_id = Some(pid);
            }

            room.settings.cols = new_cols;
            room.settings.rows = new_rows;
            if let Some(rot) = allow_rotation {
                room.settings.allow_rotation = rot;
            }
            if let Some(ghost) = ghost_preview_allowed {
                room.settings.ghost_preview_allowed = ghost;
            }

            reset_room_round(&mut room);
            let snap = room.snapshot();
            let version = room.bump_and_emit("room_reset", json!({ "state": snap }));
            Ok(Json(json!({ "ok": true, "version": version, "state": room.snapshot() })))
        }
    }
}

pub async fn host_upload_new_puzzle(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
    mut multipart: Multipart,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let code = raw_code.trim().to_uppercase();
    let room_arc = state
        .rooms
        .get(&code)
        .map(|r| Arc::clone(r.value()))
        .ok_or_else(|| err_json(StatusCode::NOT_FOUND, "Room tidak ditemukan."))?;

    let mut token = String::new();
    let mut cols_opt: Option<u32> = None;
    let mut rows_opt: Option<u32> = None;
    let mut allow_rotation_opt: Option<bool> = None;
    let mut uploaded_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| err_json(StatusCode::BAD_REQUEST, format!("Multipart tidak valid: {e}")))?
    {
        match field.name().unwrap_or_default() {
            "token" => token = field.text().await.unwrap_or_default(),
            "cols" => cols_opt = field.text().await.ok().and_then(|v| v.parse().ok()),
            "rows" => rows_opt = field.text().await.ok().and_then(|v| v.parse().ok()),
            "allow_rotation" => {
                let t = field.text().await.unwrap_or_default().to_lowercase();
                allow_rotation_opt = Some(matches!(t.as_str(), "true" | "1" | "yes" | "on"));
            }
            "image" => {
                let data = field
                    .bytes()
                    .await
                    .map_err(|e| err_json(StatusCode::BAD_REQUEST, format!("Gagal baca file: {e}")))?;
                if !data.is_empty() {
                    if data.len() > state.config.max_upload_bytes {
                        return Err(err_json(
                            StatusCode::PAYLOAD_TOO_LARGE,
                            "Ukuran gambar terlalu besar (maksimal 12 MB).",
                        ));
                    }
                    uploaded_bytes = Some(data.to_vec());
                }
            }
            _ => {}
        }
    }

    let raw = uploaded_bytes.ok_or_else(|| err_json(StatusCode::BAD_REQUEST, "Gambar wajib diunggah."))?;
    let max_dim = state.config.max_image_dim;
    let world_max = state.config.world_max_dim;
    let processed = tokio::task::spawn_blocking(move || process_uploaded_image(&raw, max_dim, world_max))
        .await
        .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memproses gambar."))?
        .map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;

    let mut room = room_arc.write().await;
    let player_idx = room
        .find_player_by_token(&token)
        .ok_or_else(|| err_json(StatusCode::UNAUTHORIZED, "Sesi tidak valid."))?;

    if room.players[player_idx].id != room.host_id {
        return Err(err_json(
            StatusCode::FORBIDDEN,
            "Hanya host yang dapat mengganti gambar puzzle.",
        ));
    }

    let new_cols = cols_opt.unwrap_or(room.settings.cols);
    let new_rows = rows_opt.unwrap_or(room.settings.rows);
    let (new_cols, new_rows) =
        validate_grid(new_cols, new_rows).map_err(|m| err_json(StatusCode::BAD_REQUEST, m))?;

    room.image = processed;
    room.image_rev += 1;
    room.settings.cols = new_cols;
    room.settings.rows = new_rows;
    room.settings.preset_id = None;
    if let Some(rot) = allow_rotation_opt {
        room.settings.allow_rotation = rot;
    }

    reset_room_round(&mut room);
    let snap = room.snapshot();
    let version = room.bump_and_emit("room_reset", json!({ "state": snap }));

    Ok(Json(json!({ "ok": true, "version": version, "state": room.snapshot() })))
}

fn reset_room_round(room: &mut crate::state::RoomData) {
    let now = now_ms();
    room.phase = RoomPhase::Playing;
    room.started_at = now;
    room.completed_at = None;
    room.pieces = generate_jigsaw_pieces(
        room.settings.rows,
        room.settings.cols,
        room.settings.allow_rotation,
    );
    for p in &mut room.players {
        p.score = 0;
        p.snapped_count = 0;
        p.streak = 0;
        p.best_streak = 0;
        p.attempts = 0;
    }
}
