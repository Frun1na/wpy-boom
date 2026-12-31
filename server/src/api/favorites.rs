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
    Json(input): Json<FavoriteCommentInput>,
) -> AppResult<Json<Value>> {
    if input.comment_key.trim().is_empty() || input.post_id <= 0 {
        return Err(HttpError::bad_request("无效的评论收藏参数"));
    }
    let image_url = input.image_url.clone();
    let owner_key = format!("comment:{}", input.comment_key);
    let saved = state.favorites.upsert_comment(input).await?;

    if !image_url.trim().is_empty() {
        spawn_archive_images(state, owner_key, vec![image_url]);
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
