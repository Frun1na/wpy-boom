use crate::{
    error::{AppResult, HttpError},
    service::history::HistoryInput,
    state::AppState,
};
use axum::{
    extract::{Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryListParams {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
}

fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

pub async fn list(
    State(state): State<AppState>,
    Query(params): Query<HistoryListParams>,
) -> AppResult<Json<Value>> {
    let (items, total) = state.history.list(params.page, params.page_size).await?;
    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": params.page.max(1),
        "pageSize": params.page_size.clamp(1, 100),
    })))
}

pub async fn upsert(
    State(state): State<AppState>,
    Json(input): Json<HistoryInput>,
) -> AppResult<Json<Value>> {
    if input.source != "qnhd" {
        return Err(HttpError::bad_request("无效的历史来源"));
    }
    let item = state.history.upsert(input).await?;
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
pub struct RemoveManyRequest {
    pub keys: Vec<String>,
}

pub async fn remove_many(
    State(state): State<AppState>,
    Json(payload): Json<RemoveManyRequest>,
) -> AppResult<Json<Value>> {
    state.history.remove_many(&payload.keys).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn clear(State(state): State<AppState>) -> AppResult<Json<Value>> {
    state.history.clear().await?;
    Ok(Json(json!({ "ok": true })))
}
