use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub static_dir: PathBuf,
    pub max_upload_bytes: usize,
    pub max_image_dim: u32,
    pub world_max_dim: f64,
    pub piece_lease_ms: u64,
    pub host_transfer_grace_ms: u64,
    pub room_idle_ttl_ms: u64,
    pub empty_room_ttl_ms: u64,
    pub snap_tolerance_ratio: f64,
    pub max_rooms: usize,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let host = std::env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = std::env::var("PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3002);

        let static_dir = std::env::var("STATIC_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("../apps/web/dist"));

        Self {
            host,
            port,
            static_dir,
            max_upload_bytes: 12 * 1024 * 1024, // 12 MB
            max_image_dim: 1600,
            world_max_dim: 1000.0,
            piece_lease_ms: 15_000,
            host_transfer_grace_ms: 30_000,
            room_idle_ttl_ms: 3_600_000,
            empty_room_ttl_ms: 600_000,
            snap_tolerance_ratio: 0.28,
            max_rooms: 200,
        }
    }
}
