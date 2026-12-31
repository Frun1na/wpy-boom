use crate::{
    error::{AppResult, HttpError},
    service::account::AccountInput,
    state::AppState,
};
use axum::{extract::State, Json};
use serde_json::{json, Value};

pub async fn get_account(State(state): State<AppState>) -> Json<Value> {
    let account = state.account.state().await;
    Json(json!(account))
}

pub async fn update_account(
    State(state): State<AppState>,
    Json(input): Json<AccountInput>,
) -> AppResult<Json<Value>> {
    let updated = state
        .account
        .save_and_login(input)
        .await
        .map_err(HttpError::bad_request)?;
    Ok(Json(json!(updated)))
}

pub async fn clear_account(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let cleared = state.account.clear().await?;
    Ok(Json(json!(cleared)))
}

pub async fn trigger_sign_in(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let updated = state
        .account
        .sign_in_if_needed(true)
        .await
        .map_err(HttpError::bad_gateway)?;
    Ok(Json(json!(updated)))
}

pub async fn refresh_profile(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let _ = state
        .account
        .refresh_user_info()
        .await
        .map_err(|e| HttpError::bad_gateway(e.to_string()))?;
    let account = state.account.state().await;
    Ok(Json(json!(account)))
}

pub async fn get_system_info(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let cache = state.image_cache.stats().await?;
    let favorite_media = state.favorite_media.stats().await?;
    let favorite_count = state.favorites.count().await?;
    let favorite_comment_count = state.favorites.count_comments().await?;
    let history_count = state.history.count().await?;

    Ok(Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "favoriteCount": favorite_count,
        "favoriteCommentCount": favorite_comment_count,
        "historyCount": history_count,
        "cache": cache,
        "favoriteMedia": favorite_media,
        "qnhdBaseUrl": state.config.qnhd_base_url,
        "accessGateEnabled": state.access_gate.enabled(),
    })))
}

pub async fn clear_cache(State(state): State<AppState>) -> AppResult<Json<Value>> {
    state.image_cache.clear().await?;
    let stats = state.image_cache.stats().await?;
    Ok(Json(json!({ "ok": true, "cache": stats })))
}
