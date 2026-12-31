use crate::{
    error::{AppResult, HttpError},
    service::favorites::FavoriteInput,
    state::AppState,
    upstream::qnhd::QnhdError,
};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteListParams {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub keyword: String,
}

fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

pub async fn list(
    State(state): State<AppState>,
    Query(params): Query<FavoriteListParams>,
) -> AppResult<Json<Value>> {
    let (items, total) = state
        .favorites
        .list(
            Some(params.source.as_str()),
            Some(params.keyword.as_str()),
            params.page,
            params.page_size,
        )
        .await?;
    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": params.page.max(1),
        "pageSize": params.page_size.clamp(1, 100),
    })))
}

pub async fn keys(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let keys = state.favorites.all_keys().await?;
    Ok(Json(json!({ "keys": keys })))
}

pub async fn get_one(
    State(state): State<AppState>,
    Path((source, post_id)): Path<(String, i64)>,
) -> AppResult<Json<Value>> {
    let item = state.favorites.get(&source, post_id).await?;
    Ok(Json(json!({
        "isFavorite": item.is_some(),
        "item": item,
    })))
}

pub async fn upsert(
    State(state): State<AppState>,
    Json(input): Json<FavoriteInput>,
) -> AppResult<Json<Value>> {
    if input.source != "qnhd" {
        return Err(HttpError::bad_request("无效的收藏来源，仅支持 qnhd"));
    }
    if input.post_id <= 0 {
        return Err(HttpError::bad_request("无效的帖子 ID"));
    }

    let images_to_cache = input.images.clone();
    let source = input.source.clone();
    let saved = state.favorites.upsert(input).await?;

    // Best-effort background image caching so favorited post photos stay viewable offline
    if source == "qnhd" && !images_to_cache.is_empty() {
        let cache = state.image_cache.clone();
        let qnhd = state.qnhd.clone();
        let account = state.account.clone();
        tokio::spawn(async move {
            let token = account.current_lake_token().await;
            for img in images_to_cache.into_iter().take(6) {
                let filename = extract_qnhd_filename(&img);
                if filename.is_empty() {
                    continue;
                }
                let cache_key = format!("qnhd:origin:{}", filename);
                if cache.get(&cache_key).await.ok().flatten().is_some() {
                    continue;
                }
                if let Ok((bytes, ct)) = qnhd
                    .fetch_image_bytes("origin", &filename, token.as_deref())
                    .await
                {
                    let _ = cache.put(&cache_key, &bytes, &ct).await;
                }
            }
        });
    }

    Ok(Json(json!({ "item": saved })))
}

pub async fn remove(
    State(state): State<AppState>,
    Path((source, post_id)): Path<(String, i64)>,
) -> AppResult<Json<Value>> {
    state.favorites.remove(&source, post_id).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn clear(State(state): State<AppState>) -> AppResult<Json<Value>> {
    state.favorites.clear().await?;
    Ok(Json(json!({ "ok": true })))
}

/// 只读拉取湖底账号原有的官方收藏，导入到本地 SQLite（不修改官方任何数据）
pub async fn import_official(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let mut imported: usize = 0;
    let mut page: u32 = 1;
    let max_pages: u32 = 10;

    while page <= max_pages {
        let data = state
            .account
            .with_lake_token(|tok| {
                let c = state.qnhd.clone();
                async move { c.get_official_favorites(&tok, page, 20).await }
            })
            .await
            .map_err(|err| match err {
                QnhdError::Unauthorized => HttpError::upstream_auth_required(),
                QnhdError::Api(msg) => HttpError::bad_gateway(msg),
                QnhdError::Network(e) => HttpError::bad_gateway(e.to_string()),
            })?;

        let list = data
            .get("list")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        if list.is_empty() {
            break;
        }
        let batch_len = list.len();
        for post in list {
            let Some(post_id) = post.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            let title = post
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("无标题")
                .to_string();
            let content = post
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let author = post
                .get("nickname")
                .and_then(|v| v.as_str())
                .unwrap_or("匿名用户")
                .to_string();
            let board_id = post.get("type").and_then(|v| v.as_i64()).unwrap_or(0);
            let tag_name = post
                .get("tag")
                .and_then(|t| t.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let post_created_at = post
                .get("created_at")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let images: Vec<String> = post
                .get("image_urls")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            let cover_image = images.first().cloned().unwrap_or_default();

            let input = FavoriteInput {
                source: "qnhd".to_string(),
                post_id,
                board_id,
                board_name: String::new(),
                title,
                content,
                author,
                tag_name,
                cover_image,
                images,
                snapshot: post,
                post_created_at,
            };
            state.favorites.upsert(input).await?;
            imported += 1;
        }
        if batch_len < 20 {
            break;
        }
        page += 1;
    }

    Ok(Json(json!({
        "imported": imported,
    })))
}

fn extract_qnhd_filename(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if !trimmed.contains('/') {
        return trimmed.to_string();
    }
    trimmed
        .split('?')
        .next()
        .unwrap_or(trimmed)
        .rsplit('/')
        .next()
        .unwrap_or("")
        .to_string()
}
