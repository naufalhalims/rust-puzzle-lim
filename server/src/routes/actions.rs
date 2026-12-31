use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde_json::json;

use crate::models::ActionEnvelope;
use crate::state::AppState;

pub async fn handle_action(
    State(state): State<Arc<AppState>>,
    Path(raw_code): Path<String>,
    Json(env): Json<ActionEnvelope>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let code = raw_code.trim().to_uppercase();
    match state.apply_action(&code, &env.token, env.action).await {
        Ok(res) => Ok(Json(res)),
        Err((status, msg)) => Err((status, Json(json!({ "ok": false, "error": msg })))),
    }
}
