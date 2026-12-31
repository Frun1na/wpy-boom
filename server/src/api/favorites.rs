use crate::{
    error::{AppResult, HttpError},
    service::{
        favorite_media::FavoriteMediaService,
        favorites::{FavoriteCommentInput, FavoriteInput},
    },
    state::AppState,
    upstream::qnhd::QnhdError,
};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteCommentListParams {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    pub post_id: Option<i64>,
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

    let images_to_archive = input.images.clone();
    let owner_key = format!("post:qnhd:{}", input.post_id);
    let saved = state.favorites.upsert(input).await?;

    // Permanently archive ALL post images into favorite_media (separate from LRU cache)
    spawn_archive_images(state, owner_key, images_to_archive);

    Ok(Json(json!({ "item": saved })))
}

pub async fn remove(
    State(state): State<AppState>,
    Path((source, post_id)): Path<(String, i64)>,
) -> AppResult<Json<Value>> {
    state.favorites.remove(&source, post_id).await?;
    let owner_key = format!("post:{}:{}", source, post_id);
    let _ = state.favorite_media.release_owner(&owner_key).await;
    Ok(Json(json!({ "ok": true })))
}

pub async fn clear(State(state): State<AppState>) -> AppResult<Json<Value>> {
    state.favorites.clear().await?;
    let _ = state
        .favorite_media
        .release_owners_by_prefix("post:")
        .await;
    Ok(Json(json!({ "ok": true })))
}

// ---- Favorite Comments ----

pub async fn list_comments(
    State(state): State<AppState>,
    Query(params): Query<FavoriteCommentListParams>,
) -> AppResult<Json<Value>> {
    let (items, total) = state
        .favorites
        .list_comments(
            params.post_id,
            Some(params.keyword.as_str()),
            params.page,
            params.page_size,
        )
        .await?;
    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": params.page.max(1),
        "pageSize": params.page_size.clamp(1, 200),
    })))
}

pub async fn comment_keys(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let keys = state.favorites.all_comment_keys().await?;
    Ok(Json(json!({ "keys": keys })))
}

pub async fn upsert_comment(
    State(state): State<AppState>,
    Json(mut input): Json<FavoriteCommentInput>,
) -> AppResult<Json<Value>> {
    if input.comment_key.trim().is_empty() || input.post_id <= 0 {
        return Err(HttpError::bad_request("无效的评论收藏参数"));
    }
    if input.kind == "sub_floor" {
        return Err(HttpError::bad_request(
            "请直接收藏顶层评论，系统会自动归档其下全部回复",
        ));
    }

    // 收藏顶层评论时，自动拉取并归档其下全部楼中楼（不限于接口默认返回的预览条数）
    if input.kind == "floor" && input.comment_id > 0 {
        enrich_floor_snapshot_sub_floors(&state, input.comment_id, &mut input.snapshot).await;
    }

    let owner_key = format!("comment:{}", input.comment_key);
    let saved = state.favorites.upsert_comment(input).await?;

    if saved.kind == "floor" && saved.comment_id > 0 {
        let _ = state
            .favorites
            .cleanup_legacy_sub_floors_for_parent(saved.comment_id, &state.favorite_media)
            .await;
    }

    let images_to_archive = collect_comment_images(&saved.image_url, &saved.snapshot);
    if !images_to_archive.is_empty() {
        spawn_archive_images(state, owner_key, images_to_archive);
    }

    Ok(Json(json!({ "item": saved })))
}

pub async fn remove_comment(
    State(state): State<AppState>,
    Path(comment_key): Path<String>,
) -> AppResult<Json<Value>> {
    state.favorites.remove_comment(&comment_key).await?;
    let owner_key = format!("comment:{}", comment_key);
    let _ = state.favorite_media.release_owner(&owner_key).await;
    Ok(Json(json!({ "ok": true })))
}

pub async fn clear_comments(State(state): State<AppState>) -> AppResult<Json<Value>> {
    state.favorites.clear_comments().await?;
    let _ = state
        .favorite_media
        .release_owners_by_prefix("comment:")
        .await;
    Ok(Json(json!({ "ok": true })))
}

/// 只读拉取湖底账号原有的官方收藏，导入到本地 SQLite 并永久归档图片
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

            let archive_imgs = images.clone();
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
            spawn_archive_images(state.clone(), format!("post:qnhd:{}", post_id), archive_imgs);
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

pub fn collect_comment_images(image_url: &str, snapshot: &Value) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut images = Vec::new();

    let mut push_unique = |raw: &str| {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            images.push(trimmed.to_string());
        }
    };

    push_unique(image_url);
    if let Some(snap_img) = snapshot.get("image_url").and_then(|v| v.as_str()) {
        push_unique(snap_img);
    }
    if let Some(subs) = snapshot.get("sub_floors").and_then(|v| v.as_array()) {
        for sub in subs {
            if let Some(sub_img) = sub.get("image_url").and_then(|v| v.as_str()) {
                push_unique(sub_img);
            }
        }
    }
    images
}

async fn enrich_floor_snapshot_sub_floors(
    state: &AppState,
    floor_id: i64,
    snapshot: &mut Value,
) {
    let existing_cnt = snapshot
        .get("sub_floor_cnt")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let existing_subs = snapshot
        .get("sub_floors")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    if existing_cnt <= 0 && existing_subs.is_empty() {
        return;
    }

    let fetched = fetch_all_floor_replies(state, floor_id).await;
    let final_subs = match fetched {
        Some(items) if !items.is_empty() => items,
        _ => existing_subs,
    };

    if !snapshot.is_object() {
        *snapshot = json!({});
    }
    if let Some(obj) = snapshot.as_object_mut() {
        let cnt = final_subs.len() as i64;
        obj.insert("sub_floors".to_string(), Value::Array(final_subs));
        obj.insert("sub_floor_cnt".to_string(), Value::from(cnt));
    }
}

async fn fetch_all_floor_replies(state: &AppState, floor_id: i64) -> Option<Vec<Value>> {
    const PAGE_SIZE: u32 = 20;
    const MAX_PAGES: u32 = 30;

    let mut collected = Vec::new();
    let mut seen_ids = HashSet::new();
    let mut page = 1u32;

    while page <= MAX_PAGES {
        let res = state
            .account
            .with_lake_token(|tok| {
                let c = state.qnhd.clone();
                async move { c.get_floor_replies(&tok, floor_id, page, PAGE_SIZE).await }
            })
            .await;

        let data = match res {
            Ok(d) => d,
            Err(err) => {
                tracing::warn!(floor_id, page, %err, "failed to fetch floor replies while bookmarking");
                return if collected.is_empty() {
                    None
                } else {
                    Some(collected)
                };
            }
        };

        let batch = data
            .get("list")
            .or_else(|| data.get("replys"))
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let total = data.get("total").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        let batch_len = batch.len();

        if batch_len == 0 {
            break;
        }

        for item in batch {
            if let Some(id) = item.get("id").and_then(|v| v.as_i64()) {
                if id > 0 && !seen_ids.insert(id) {
                    continue;
                }
            }
            collected.push(item);
        }

        if batch_len < PAGE_SIZE as usize || (total > 0 && collected.len() >= total) {
            break;
        }
        page += 1;
    }

    Some(collected)
}

pub fn spawn_archive_images(state: AppState, owner_key: String, raw_images: Vec<String>) {
    if raw_images.is_empty() {
        return;
    }
    tokio::spawn(async move {
        let token = state.account.current_lake_token().await;
        for raw in raw_images {
            let Some((media_key, filename)) = FavoriteMediaService::canonical_qnhd_key(&raw) else {
                continue;
            };
            // Already archived permanently? Just add reference
            if state
                .favorite_media
                .has_media(&media_key)
                .await
                .unwrap_or(false)
            {
                let _ = state.favorite_media.link_ref(&owner_key, &media_key).await;
                continue;
            }
            // Reuse already-cached bytes from LRU cache if present
            if let Ok(Some((bytes, ct))) = state.image_cache.get(&media_key).await {
                let _ = state
                    .favorite_media
                    .put_and_link(&owner_key, &media_key, &bytes, &ct)
                    .await;
                continue;
            }
            // Otherwise fetch original image from upstream and archive permanently
            if let Ok((bytes, ct)) = state
                .qnhd
                .fetch_image_bytes("origin", &filename, token.as_deref())
                .await
            {
                let _ = state
                    .favorite_media
                    .put_and_link(&owner_key, &media_key, &bytes, &ct)
                    .await;
            }
        }
    });
}
