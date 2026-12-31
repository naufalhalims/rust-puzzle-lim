use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use dashmap::DashMap;
use rand::Rng;
use serde_json::json;
use tokio::sync::{broadcast, RwLock};
use uuid::Uuid;

use crate::config::AppConfig;
use crate::models::{
    PieceState, PieceZone, PlayerAction, PodiumEntry, RoomPhase, RoomSettings, RoomSnapshot,
    ServerPlayer, SseMessage,
};
use crate::puzzle_gen::{generate_jigsaw_pieces, ProcessedImage};

const ROOM_CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const PLAYER_COLORS: &[&str] = &[
    "#10b981", // emerald
    "#38bdf8", // sky
    "#f59e0b", // amber
    "#f43f5e", // rose
    "#a78bfa", // violet
    "#22d3ee", // cyan
    "#fb923c", // orange
    "#a3e635", // lime
    "#e879f9", // fuchsia
    "#2dd4bf", // teal
];

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub struct RoomData {
    pub code: String,
    pub version: u64,
    pub phase: RoomPhase,
    pub host_id: String,
    pub image: ProcessedImage,
    pub image_rev: u32,
    pub settings: RoomSettings,
    pub players: Vec<ServerPlayer>,
    pub pieces: Vec<PieceState>,
    pub started_at: u64,
    pub completed_at: Option<u64>,
    pub last_activity_at: u64,
    pub empty_since: Option<u64>,
    pub tx: broadcast::Sender<SseMessage>,
}

impl RoomData {
    pub fn piece_dimensions(&self) -> (f64, f64) {
        (
            self.image.board_width / self.settings.cols as f64,
            self.image.board_height / self.settings.rows as f64,
        )
    }

    pub fn snapped_count(&self) -> u32 {
        self.pieces
            .iter()
            .filter(|p| p.zone == PieceZone::Snapped)
            .count() as u32
    }

    pub fn compute_podium(&self) -> Vec<PodiumEntry> {
        let mut ranked: Vec<&ServerPlayer> = self.players.iter().collect();
        ranked.sort_by(|a, b| {
            b.score
                .cmp(&a.score)
                .then_with(|| b.snapped_count.cmp(&a.snapped_count))
                .then_with(|| b.best_streak.cmp(&a.best_streak))
                .then_with(|| a.joined_at.cmp(&b.joined_at))
        });

        ranked
            .into_iter()
            .enumerate()
            .map(|(i, p)| {
                let accuracy_pct = if p.attempts == 0 {
                    100
                } else {
                    ((p.snapped_count as f64 / p.attempts as f64) * 100.0)
                        .round()
                        .clamp(0.0, 100.0) as u32
                };
                PodiumEntry {
                    rank: (i + 1) as u32,
                    player_id: p.id.clone(),
                    name: p.name.clone(),
                    color: p.color.clone(),
                    score: p.score,
                    snapped_count: p.snapped_count,
                    best_streak: p.best_streak,
                    accuracy_pct,
                }
            })
            .collect()
    }

    pub fn snapshot(&self) -> RoomSnapshot {
        let (pw, ph) = self.piece_dimensions();
        RoomSnapshot {
            code: self.code.clone(),
            version: self.version,
            phase: self.phase,
            host_id: self.host_id.clone(),
            image_url: format!("/api/rooms/{}/image?rev={}", self.code, self.image_rev),
            image_rev: self.image_rev,
            image_width: self.image.width,
            image_height: self.image.height,
            board_width: self.image.board_width,
            board_height: self.image.board_height,
            piece_width: pw,
            piece_height: ph,
            settings: self.settings.clone(),
            players: self.players.iter().map(ServerPlayer::to_public).collect(),
            pieces: self.pieces.clone(),
            started_at: self.started_at,
            completed_at: self.completed_at,
            total_pieces: self.pieces.len() as u32,
            snapped_pieces: self.snapped_count(),
            podium: self.compute_podium(),
            server_time: now_ms(),
        }
    }

    pub fn bump_and_emit(&mut self, event: &str, data: serde_json::Value) -> u64 {
        self.version += 1;
        self.last_activity_at = now_ms();
        let msg = SseMessage {
            event: event.to_string(),
            version: self.version,
            data,
        };
        let _ = self.tx.send(msg);
        self.version
    }

    pub fn next_color(&self) -> String {
        for &c in PLAYER_COLORS {
            if !self.players.iter().any(|p| p.color == c) {
                return c.to_string();
            }
        }
        PLAYER_COLORS[self.players.len() % PLAYER_COLORS.len()].to_string()
    }

    pub fn find_player_by_token(&self, token: &str) -> Option<usize> {
        self.players.iter().position(|p| p.token == token)
    }

    pub fn name_taken(&self, name: &str, ignore_token: Option<&str>) -> bool {
        let lower = name.trim().to_lowercase();
        self.players.iter().any(|p| {
            if let Some(tok) = ignore_token {
                if p.token == tok {
                    return false;
                }
            }
            p.name.trim().to_lowercase() == lower
        })
    }

    pub fn release_locks_for_player(&mut self, player_id: &str) -> Vec<u32> {
        let mut released = Vec::new();
        for piece in &mut self.pieces {
            if piece.locked_by.as_deref() == Some(player_id) {
                piece.locked_by = None;
                piece.lock_expires_at = None;
                released.push(piece.id);
            }
        }
        released
    }
}

pub struct AppState {
    pub config: AppConfig,
    pub rooms: DashMap<String, Arc<RwLock<RoomData>>>,
    pub presets: DashMap<String, ProcessedImage>,
    pub started_at: Instant,
}

impl AppState {
    pub fn new(config: AppConfig) -> Arc<Self> {
        let state = Arc::new(Self {
            config,
            rooms: DashMap::new(),
            presets: DashMap::new(),
            started_at: Instant::now(),
        });
        state
    }

    pub fn get_or_generate_preset(&self, preset_id: &str) -> Result<ProcessedImage, String> {
        if let Some(cached) = self.presets.get(preset_id) {
            return Ok(cached.clone());
        }
        let img = crate::puzzle_gen::generate_preset_image(preset_id, self.config.world_max_dim)?;
        self.presets.insert(preset_id.to_string(), img.clone());
        Ok(img)
    }

    pub fn generate_room_code(&self) -> String {
        let mut rng = rand::rng();
        for _ in 0..80 {
            let code: String = (0..6)
                .map(|_| {
                    let i = rng.random_range(0..ROOM_CODE_ALPHABET.len());
                    ROOM_CODE_ALPHABET[i] as char
                })
                .collect();
            if !self.rooms.contains_key(&code) {
                return code;
            }
        }
        Uuid::new_v4().simple().to_string()[..6].to_uppercase()
    }

    pub fn create_room(
        &self,
        host_name: String,
        image: ProcessedImage,
        settings: RoomSettings,
    ) -> Result<(String, String, String, RoomSnapshot), String> {
        if self.rooms.len() >= self.config.max_rooms {
            return Err("Batas maksimal room aktif tercapai. Coba lagi sebentar.".to_string());
        }

        let clean_name = sanitize_name(&host_name)?;
        let code = self.generate_room_code();
        let now = now_ms();

        let host_id = format!("p_{}", &Uuid::new_v4().simple().to_string()[..8]);
        let host_token = Uuid::new_v4().to_string();

        let host = ServerPlayer {
            id: host_id.clone(),
            token: host_token.clone(),
            name: clean_name,
            color: PLAYER_COLORS[0].to_string(),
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

        let pieces = generate_jigsaw_pieces(settings.rows, settings.cols, settings.allow_rotation);
        let (tx, _) = broadcast::channel(512);

        let room = RoomData {
            code: code.clone(),
            version: 1,
            phase: RoomPhase::Playing,
            host_id: host_id.clone(),
            image,
            image_rev: 1,
            settings,
            players: vec![host],
            pieces,
            started_at: now,
            completed_at: None,
            last_activity_at: now,
            empty_since: None,
            tx,
        };

        let snapshot = room.snapshot();
        self.rooms.insert(code.clone(), Arc::new(RwLock::new(room)));

        Ok((code, host_id, host_token, snapshot))
    }

    pub async fn apply_action(
        &self,
        code: &str,
        token: &str,
        action: PlayerAction,
    ) -> Result<serde_json::Value, (axum::http::StatusCode, String)> {
        use axum::http::StatusCode;

        let room_arc = self
            .rooms
            .get(code)
            .map(|r| Arc::clone(r.value()))
            .ok_or((StatusCode::NOT_FOUND, "Room tidak ditemukan.".to_string()))?;

        let mut room = room_arc.write().await;
        let player_idx = room
            .find_player_by_token(token)
            .ok_or((StatusCode::UNAUTHORIZED, "Sesi pemain tidak valid.".to_string()))?;

        let now = now_ms();
        room.players[player_idx].last_seen_at = now;
        let player_id = room.players[player_idx].id.clone();
        let player_name = room.players[player_idx].name.clone();
        let player_color = room.players[player_idx].color.clone();

        match action {
            PlayerAction::Grab { piece_id } => {
                let lease_until = now + self.config.piece_lease_ms;
                let piece = room
                    .pieces
                    .iter_mut()
                    .find(|p| p.id == piece_id)
                    .ok_or((StatusCode::NOT_FOUND, "Kepingan tidak ditemukan.".to_string()))?;

                if piece.zone == PieceZone::Snapped {
                    return Err((StatusCode::CONFLICT, "Kepingan sudah terpasang.".to_string()));
                }

                if let Some(ref owner) = piece.locked_by {
                    let expired = piece.lock_expires_at.map(|t| t <= now).unwrap_or(true);
                    if owner != &player_id && !expired {
                        return Err((
                            StatusCode::CONFLICT,
                            "Kepingan sedang dipegang pemain lain.".to_string(),
                        ));
                    }
                }

                // Release any other piece previously held by this player
                let mut auto_released = Vec::new();
                for p in &mut room.pieces {
                    if p.id != piece_id && p.locked_by.as_deref() == Some(player_id.as_str()) {
                        p.locked_by = None;
                        p.lock_expires_at = None;
                        auto_released.push(p.id);
                    }
                }
                if !auto_released.is_empty() {
                    room.bump_and_emit(
                        "piece_released",
                        json!({ "piece_ids": auto_released, "reason": "switched_piece" }),
                    );
                }

                let piece = room.pieces.iter_mut().find(|p| p.id == piece_id).unwrap();
                piece.locked_by = Some(player_id.clone());
                piece.lock_expires_at = Some(lease_until);

                let version = room.bump_and_emit(
                    "piece_locked",
                    json!({
                        "piece_id": piece_id,
                        "player_id": player_id,
                        "player_name": player_name,
                        "player_color": player_color,
                        "lock_expires_at": lease_until,
                    }),
                );

                Ok(json!({ "ok": true, "version": version, "lock_expires_at": lease_until }))
            }

            PlayerAction::Move {
                piece_id,
                x,
                y,
                zone,
                rotation,
            } => {
                if !x.is_finite() || !y.is_finite() {
                    return Err((StatusCode::BAD_REQUEST, "Koordinat tidak valid.".to_string()));
                }
                let lease_until = now + self.config.piece_lease_ms;
                let allow_rot = room.settings.allow_rotation;
                let bw = room.image.board_width;
                let bh = room.image.board_height;

                let piece = room
                    .pieces
                    .iter_mut()
                    .find(|p| p.id == piece_id)
                    .ok_or((StatusCode::NOT_FOUND, "Kepingan tidak ditemukan.".to_string()))?;

                if piece.zone == PieceZone::Snapped {
                    return Err((StatusCode::CONFLICT, "Kepingan sudah terpasang.".to_string()));
                }

                let expired = piece.lock_expires_at.map(|t| t <= now).unwrap_or(true);
                if let Some(ref owner) = piece.locked_by {
                    if owner != &player_id && !expired {
                        return Err((
                            StatusCode::CONFLICT,
                            "Kepingan sedang dipegang pemain lain.".to_string(),
                        ));
                    }
                }

                let clamped_x = x.clamp(-bw * 0.4, bw * 1.4);
                let clamped_y = y.clamp(-bh * 0.4, bh * 1.4);
                let target_zone = match zone {
                    PieceZone::Tray => PieceZone::Tray,
                    PieceZone::Board | PieceZone::Snapped => PieceZone::Board,
                };

                piece.locked_by = Some(player_id.clone());
                piece.lock_expires_at = Some(lease_until);
                piece.x = clamped_x;
                piece.y = clamped_y;
                piece.zone = target_zone;
                if let Some(rot) = rotation {
                    if allow_rot && matches!(rot, 0 | 90 | 180 | 270) {
                        piece.rotation = rot;
                    }
                }
                let final_rot = piece.rotation;

                let version = room.bump_and_emit(
                    "piece_moved",
                    json!({
                        "piece_id": piece_id,
                        "player_id": player_id,
                        "player_name": player_name,
                        "player_color": player_color,
                        "x": clamped_x,
                        "y": clamped_y,
                        "zone": target_zone,
                        "rotation": final_rot,
                        "lock_expires_at": lease_until,
                    }),
                );

                Ok(json!({ "ok": true, "version": version }))
            }

            PlayerAction::Rotate { piece_id, rotation } => {
                if !room.settings.allow_rotation {
                    return Err((
                        StatusCode::BAD_REQUEST,
                        "Mode rotasi tidak aktif di room ini.".to_string(),
                    ));
                }
                if !matches!(rotation, 0 | 90 | 180 | 270) {
                    return Err((StatusCode::BAD_REQUEST, "Sudut rotasi tidak valid.".to_string()));
                }

                let piece = room
                    .pieces
                    .iter_mut()
                    .find(|p| p.id == piece_id)
                    .ok_or((StatusCode::NOT_FOUND, "Kepingan tidak ditemukan.".to_string()))?;

                if piece.zone == PieceZone::Snapped {
                    return Err((StatusCode::CONFLICT, "Kepingan sudah terpasang.".to_string()));
                }
                let expired = piece.lock_expires_at.map(|t| t <= now).unwrap_or(true);
                if let Some(ref owner) = piece.locked_by {
                    if owner != &player_id && !expired {
                        return Err((
                            StatusCode::CONFLICT,
                            "Kepingan sedang dipegang pemain lain.".to_string(),
                        ));
                    }
                }

                piece.rotation = rotation;
                let x = piece.x;
                let y = piece.y;
                let zone = piece.zone;
                let lock_expires_at = piece.lock_expires_at;

                let version = room.bump_and_emit(
                    "piece_moved",
                    json!({
                        "piece_id": piece_id,
                        "player_id": player_id,
                        "player_name": player_name,
                        "player_color": player_color,
                        "x": x,
                        "y": y,
                        "zone": zone,
                        "rotation": rotation,
                        "lock_expires_at": lock_expires_at,
                    }),
                );

                Ok(json!({ "ok": true, "version": version }))
            }

            PlayerAction::Drop {
                piece_id,
                x,
                y,
                zone,
                rotation,
            } => {
                if !x.is_finite() || !y.is_finite() {
                    return Err((StatusCode::BAD_REQUEST, "Koordinat tidak valid.".to_string()));
                }

                let (pw, ph) = room.piece_dimensions();
                let bw = room.image.board_width;
                let bh = room.image.board_height;
                let allow_rot = room.settings.allow_rotation;
                let snap_radius = pw.min(ph) * self.config.snap_tolerance_ratio;

                let piece_idx = room
                    .pieces
                    .iter()
                    .position(|p| p.id == piece_id)
                    .ok_or((StatusCode::NOT_FOUND, "Kepingan tidak ditemukan.".to_string()))?;

                if room.pieces[piece_idx].zone == PieceZone::Snapped {
                    return Err((StatusCode::CONFLICT, "Kepingan sudah terpasang.".to_string()));
                }

                let expired = room.pieces[piece_idx]
                    .lock_expires_at
                    .map(|t| t <= now)
                    .unwrap_or(true);
                if let Some(ref owner) = room.pieces[piece_idx].locked_by {
                    if owner != &player_id && !expired {
                        return Err((
                            StatusCode::CONFLICT,
                            "Kepingan sedang dipegang pemain lain.".to_string(),
                        ));
                    }
                }

                if let Some(rot) = rotation {
                    if allow_rot && matches!(rot, 0 | 90 | 180 | 270) {
                        room.pieces[piece_idx].rotation = rot;
                    }
                }

                let target_x = room.pieces[piece_idx].col as f64 * pw;
                let target_y = room.pieces[piece_idx].row as f64 * ph;
                let dist = ((x - target_x).powi(2) + (y - target_y).powi(2)).sqrt();
                let rotation_ok = !allow_rot || room.pieces[piece_idx].rotation == 0;
                let should_snap = zone != PieceZone::Tray && dist <= snap_radius && rotation_ok;

                if should_snap {
                    room.pieces[piece_idx].zone = PieceZone::Snapped;
                    room.pieces[piece_idx].x = target_x;
                    room.pieces[piece_idx].y = target_y;
                    room.pieces[piece_idx].rotation = 0;
                    room.pieces[piece_idx].locked_by = None;
                    room.pieces[piece_idx].lock_expires_at = None;
                    room.pieces[piece_idx].snapped_by = Some(player_id.clone());
                    room.pieces[piece_idx].snapped_at = Some(now);

                    let p = &mut room.players[player_idx];
                    p.attempts += 1;
                    p.snapped_count += 1;
                    p.streak += 1;
                    if p.streak > p.best_streak {
                        p.best_streak = p.streak;
                    }
                    let bonus = p.streak.saturating_sub(1).min(5) * 20;
                    let score_delta = 100 + bonus;
                    p.score += score_delta;

                    let p_score = p.score;
                    let p_streak = p.streak;
                    let p_snapped = p.snapped_count;
                    let p_best = p.best_streak;
                    let p_attempts = p.attempts;

                    let snapped_pieces = room.snapped_count();
                    let total_pieces = room.pieces.len() as u32;

                    let version = room.bump_and_emit(
                        "piece_snapped",
                        json!({
                            "piece_id": piece_id,
                            "player_id": player_id,
                            "player_name": player_name,
                            "player_color": player_color,
                            "x": target_x,
                            "y": target_y,
                            "score_delta": score_delta,
                            "player_score": p_score,
                            "player_streak": p_streak,
                            "player_best_streak": p_best,
                            "player_snapped_count": p_snapped,
                            "player_attempts": p_attempts,
                            "snapped_pieces": snapped_pieces,
                            "total_pieces": total_pieces,
                        }),
                    );

                    let mut completed = false;
                    if snapped_pieces == total_pieces && room.phase != RoomPhase::Completed {
                        completed = true;
                        room.phase = RoomPhase::Completed;
                        room.completed_at = Some(now);
                        let duration_ms = now.saturating_sub(room.started_at);
                        let podium = room.compute_podium();
                        room.bump_and_emit(
                            "puzzle_completed",
                            json!({
                                "completed_at": now,
                                "duration_ms": duration_ms,
                                "podium": podium,
                            }),
                        );
                    }

                    Ok(json!({
                        "ok": true,
                        "snapped": true,
                        "completed": completed,
                        "score_delta": score_delta,
                        "version": version,
                    }))
                } else {
                    let final_zone = match zone {
                        PieceZone::Tray => PieceZone::Tray,
                        PieceZone::Board | PieceZone::Snapped => PieceZone::Board,
                    };
                    let clamped_x = if final_zone == PieceZone::Tray {
                        0.0
                    } else {
                        x.clamp(-bw * 0.35, bw * 1.35)
                    };
                    let clamped_y = if final_zone == PieceZone::Tray {
                        0.0
                    } else {
                        y.clamp(-bh * 0.35, bh * 1.35)
                    };

                    room.pieces[piece_idx].zone = final_zone;
                    room.pieces[piece_idx].x = clamped_x;
                    room.pieces[piece_idx].y = clamped_y;
                    room.pieces[piece_idx].locked_by = None;
                    room.pieces[piece_idx].lock_expires_at = None;
                    let final_rot = room.pieces[piece_idx].rotation;

                    if final_zone == PieceZone::Board {
                        // Track attempt & reset streak if placed on board without snapping
                        let p = &mut room.players[player_idx];
                        p.attempts += 1;
                        p.streak = 0;
                    }

                    let version = room.bump_and_emit(
                        "piece_placed",
                        json!({
                            "piece_id": piece_id,
                            "player_id": player_id,
                            "player_name": player_name,
                            "x": clamped_x,
                            "y": clamped_y,
                            "zone": final_zone,
                            "rotation": final_rot,
                        }),
                    );

                    Ok(json!({
                        "ok": true,
                        "snapped": false,
                        "version": version,
                    }))
                }
            }

            PlayerAction::Release { piece_id } => {
                let mut released = Vec::new();
                if let Some(piece) = room.pieces.iter_mut().find(|p| p.id == piece_id) {
                    if piece.locked_by.as_deref() == Some(player_id.as_str()) {
                        piece.locked_by = None;
                        piece.lock_expires_at = None;
                        released.push(piece.id);
                    }
                }
                let version = if !released.is_empty() {
                    room.bump_and_emit(
                        "piece_released",
                        json!({ "piece_ids": released, "reason": "manual_release" }),
                    )
                } else {
                    room.version
                };
                Ok(json!({ "ok": true, "version": version }))
            }

            PlayerAction::Ping { x, y } => {
                if !x.is_finite() || !y.is_finite() {
                    return Err((StatusCode::BAD_REQUEST, "Koordinat ping tidak valid.".to_string()));
                }
                let bw = room.image.board_width;
                let bh = room.image.board_height;
                let cx = x.clamp(0.0, bw);
                let cy = y.clamp(0.0, bh);
                let version = room.bump_and_emit(
                    "social_event",
                    json!({
                        "kind": "ping",
                        "player_id": player_id,
                        "player_name": player_name,
                        "player_color": player_color,
                        "x": cx,
                        "y": cy,
                    }),
                );
                Ok(json!({ "ok": true, "version": version }))
            }

            PlayerAction::Emote { emoji } => {
                let allowed = ["🔥", "👏", "👀", "😂", "🎉", "💡", "⚡", "❤️"];
                if !allowed.contains(&emoji.as_str()) {
                    return Err((StatusCode::BAD_REQUEST, "Emote tidak didukung.".to_string()));
                }
                let version = room.bump_and_emit(
                    "social_event",
                    json!({
                        "kind": "emote",
                        "player_id": player_id,
                        "player_name": player_name,
                        "player_color": player_color,
                        "emoji": emoji,
                    }),
                );
                Ok(json!({ "ok": true, "version": version }))
            }

            PlayerAction::Leave => {
                let released = room.release_locks_for_player(&player_id);
                if !released.is_empty() {
                    room.bump_and_emit(
                        "piece_released",
                        json!({ "piece_ids": released, "reason": "player_left" }),
                    );
                }
                room.players.retain(|p| p.id != player_id);

                if room.players.is_empty() {
                    room.empty_since = Some(now);
                    drop(room);
                    self.rooms.remove(code);
                    return Ok(json!({ "ok": true, "room_closed": true }));
                }

                let mut host_transferred = false;
                if room.host_id == player_id {
                    if let Some(next_host) = room
                        .players
                        .iter()
                        .find(|p| p.connected)
                        .or_else(|| room.players.first())
                    {
                        room.host_id = next_host.id.clone();
                        host_transferred = true;
                    }
                }

                let players_pub: Vec<_> = room.players.iter().map(ServerPlayer::to_public).collect();
                let host_id = room.host_id.clone();
                let version = room.bump_and_emit(
                    "player_presence",
                    json!({
                        "kind": if host_transferred { "host_transferred" } else { "left" },
                        "player_id": player_id,
                        "player_name": player_name,
                        "host_id": host_id,
                        "players": players_pub,
                    }),
                );

                Ok(json!({ "ok": true, "version": version }))
            }
        }
    }

    pub fn spawn_janitor(self: &Arc<Self>) {
        let state = Arc::clone(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(std::time::Duration::from_secs(3));
            loop {
                interval.tick().await;
                state.run_maintenance_tick().await;
            }
        });
    }

    pub async fn run_maintenance_tick(&self) {
        let now = now_ms();
        let codes: Vec<String> = self.rooms.iter().map(|e| e.key().clone()).collect();
        let mut to_remove = Vec::new();

        for code in codes {
            let Some(room_arc) = self.rooms.get(&code).map(|r| Arc::clone(r.value())) else {
                continue;
            };
            let mut room = room_arc.write().await;

            // 1. Release expired piece leases
            let mut expired_ids = Vec::new();
            for piece in &mut room.pieces {
                if piece.locked_by.is_some()
                    && piece.lock_expires_at.map(|t| t <= now).unwrap_or(true)
                {
                    piece.locked_by = None;
                    piece.lock_expires_at = None;
                    expired_ids.push(piece.id);
                }
            }
            if !expired_ids.is_empty() {
                room.bump_and_emit(
                    "piece_released",
                    json!({ "piece_ids": expired_ids, "reason": "lease_expired" }),
                );
            }

            // 2. Auto host transfer if host offline > grace period
            let host_offline_too_long = room
                .players
                .iter()
                .find(|p| p.id == room.host_id)
                .map(|h| {
                    !h.connected
                        && h.disconnected_at
                            .map(|t| now.saturating_sub(t) >= self.config.host_transfer_grace_ms)
                            .unwrap_or(false)
                })
                .unwrap_or(true);

            if host_offline_too_long {
                if let Some(next_host) = room
                    .players
                    .iter()
                    .find(|p| p.connected && p.id != room.host_id)
                    .map(|p| (p.id.clone(), p.name.clone()))
                {
                    room.host_id = next_host.0.clone();
                    let new_host_id = room.host_id.clone();
                    let players_pub: Vec<_> =
                        room.players.iter().map(ServerPlayer::to_public).collect();
                    room.bump_and_emit(
                        "player_presence",
                        json!({
                            "kind": "host_transferred",
                            "player_id": next_host.0,
                            "player_name": next_host.1,
                            "host_id": new_host_id,
                            "players": players_pub,
                        }),
                    );
                }
            }

            // 3. Room idle / empty cleanup
            let all_offline = room.players.iter().all(|p| !p.connected);
            if all_offline {
                if room.empty_since.is_none() {
                    room.empty_since = Some(now);
                }
            } else {
                room.empty_since = None;
            }

            let empty_expired = room
                .empty_since
                .map(|t| now.saturating_sub(t) >= self.config.empty_room_ttl_ms)
                .unwrap_or(false);
            let idle_expired = now.saturating_sub(room.last_activity_at) >= self.config.room_idle_ttl_ms;

            if empty_expired || idle_expired {
                to_remove.push(code);
            }
        }

        for code in to_remove {
            self.rooms.remove(&code);
        }
    }
}

pub fn sanitize_name(raw: &str) -> Result<String, String> {
    let trimmed: String = raw
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(24)
        .collect();
    if trimmed.is_empty() {
        return Err("Nickname tidak boleh kosong.".to_string());
    }
    Ok(trimmed)
}

pub fn validate_grid(cols: u32, rows: u32) -> Result<(u32, u32), String> {
    if !(2..=15).contains(&cols) || !(2..=15).contains(&rows) {
        return Err("Ukuran grid harus antara 2x2 hingga 15x15.".to_string());
    }
    if cols * rows > 180 {
        return Err("Maksimal 180 kepingan per room.".to_string());
    }
    Ok((cols, rows))
}
