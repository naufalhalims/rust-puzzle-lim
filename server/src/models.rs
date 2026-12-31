use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PieceZone {
    Tray,
    Board,
    Snapped,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PieceEdges {
    /// 0 = flat outer edge, 1 = protruding tab, -1 = indented blank
    pub top: i8,
    pub right: i8,
    pub bottom: i8,
    pub left: i8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PieceState {
    pub id: u32,
    pub row: u32,
    pub col: u32,
    pub edges: PieceEdges,
    pub is_edge: bool,
    pub zone: PieceZone,
    pub tray_order: u32,
    pub x: f64,
    pub y: f64,
    pub rotation: u16,
    pub locked_by: Option<String>,
    pub lock_expires_at: Option<u64>,
    pub snapped_by: Option<String>,
    pub snapped_at: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlayerPublic {
    pub id: String,
    pub name: String,
    pub color: String,
    pub connected: bool,
    pub score: u32,
    pub snapped_count: u32,
    pub streak: u32,
    pub best_streak: u32,
    pub attempts: u32,
    pub joined_at: u64,
}

#[derive(Clone, Debug)]
pub struct ServerPlayer {
    pub id: String,
    pub token: String,
    pub name: String,
    pub color: String,
    pub connected: bool,
    pub active_streams: u32,
    pub disconnected_at: Option<u64>,
    pub score: u32,
    pub snapped_count: u32,
    pub streak: u32,
    pub best_streak: u32,
    pub attempts: u32,
    pub joined_at: u64,
    pub last_seen_at: u64,
}

impl ServerPlayer {
    pub fn to_public(&self) -> PlayerPublic {
        PlayerPublic {
            id: self.id.clone(),
            name: self.name.clone(),
            color: self.color.clone(),
            connected: self.connected,
            score: self.score,
            snapped_count: self.snapped_count,
            streak: self.streak,
            best_streak: self.best_streak,
            attempts: self.attempts,
            joined_at: self.joined_at,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RoomPhase {
    Playing,
    Completed,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RoomSettings {
    pub cols: u32,
    pub rows: u32,
    pub allow_rotation: bool,
    pub ghost_preview_allowed: bool,
    pub preset_id: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PodiumEntry {
    pub rank: u32,
    pub player_id: String,
    pub name: String,
    pub color: String,
    pub score: u32,
    pub snapped_count: u32,
    pub best_streak: u32,
    pub accuracy_pct: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RoomSnapshot {
    pub code: String,
    pub version: u64,
    pub phase: RoomPhase,
    pub host_id: String,
    pub image_url: String,
    pub image_rev: u32,
    pub image_width: u32,
    pub image_height: u32,
    pub board_width: f64,
    pub board_height: f64,
    pub piece_width: f64,
    pub piece_height: f64,
    pub settings: RoomSettings,
    pub players: Vec<PlayerPublic>,
    pub pieces: Vec<PieceState>,
    pub started_at: u64,
    pub completed_at: Option<u64>,
    pub total_pieces: u32,
    pub snapped_pieces: u32,
    pub podium: Vec<PodiumEntry>,
    pub server_time: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SseMessage {
    pub event: String,
    pub version: u64,
    pub data: serde_json::Value,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PresetInfo {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub preview_url: String,
}

#[derive(Debug, Deserialize)]
pub struct JoinRoomRequest {
    pub name: Option<String>,
    pub token: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct JoinRoomResponse {
    pub ok: bool,
    pub room_code: String,
    pub player_id: String,
    pub token: String,
    pub reconnected: bool,
    pub state: RoomSnapshot,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum PlayerAction {
    Grab {
        piece_id: u32,
    },
    Move {
        piece_id: u32,
        x: f64,
        y: f64,
        zone: PieceZone,
        rotation: Option<u16>,
    },
    Drop {
        piece_id: u32,
        x: f64,
        y: f64,
        zone: PieceZone,
        rotation: Option<u16>,
    },
    Rotate {
        piece_id: u32,
        rotation: u16,
    },
    Release {
        piece_id: u32,
    },
    Ping {
        x: f64,
        y: f64,
    },
    Emote {
        emoji: String,
    },
    Leave,
}

#[derive(Debug, Deserialize)]
pub struct ActionEnvelope {
    pub token: String,
    pub action: PlayerAction,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HostAction {
    Kick {
        target_id: String,
    },
    Restart {
        cols: Option<u32>,
        rows: Option<u32>,
        allow_rotation: Option<bool>,
        ghost_preview_allowed: Option<bool>,
        preset_id: Option<String>,
    },
    UpdateSettings {
        ghost_preview_allowed: Option<bool>,
    },
}

#[derive(Debug, Deserialize)]
pub struct HostEnvelope {
    pub token: String,
    pub action: HostAction,
}
