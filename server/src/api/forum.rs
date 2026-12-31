use crate::{
    error::{AppResult, HttpError},
    state::AppState,
    upstream::qnhd::{FloorQuery, PostQuery, QnhdError},
};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

fn map_qnhd_error(err: QnhdError) -> HttpError {
    match err {
        QnhdError::Unauthorized => HttpError::upstream_auth_required(),
        QnhdError::Api(msg) => HttpError::bad_gateway(msg),
        QnhdError::Network(e) => HttpError::bad_gateway(format!("连接青年湖底失败: {}", e)),
    }
}

pub async fn get_meta(State(state): State<AppState>) -> AppResult<Json<Value>> {
    if state.account.current_lake_token().await.is_none()
        && state.account.relogin_lake().await.is_err()
    {
        return Err(HttpError::upstream_auth_required());
    }

    let account = state.account.clone();
    let qnhd = state.qnhd.clone();

    let (post_types_res, departments_res, hot_tags_res, rec_tag_res) = tokio::join!(
        account.with_lake_token(|tok| {
            let c = qnhd.clone();
            async move { c.get_post_types(&tok).await }
        }),
        account.with_lake_token(|tok| {
            let c = qnhd.clone();
            async move { c.get_departments(&tok).await }
        }),
        account.with_lake_token(|tok| {
            let c = qnhd.clone();
            async move { c.get_hot_tags(&tok).await }
        }),
        account.with_lake_token(|tok| {
            let c = qnhd.clone();
            async move { c.get_rec_tag(&tok).await }
        }),
    );

    let post_types = match post_types_res {
        Ok(v) => v.get("list").cloned().unwrap_or_else(|| json!([])),
        Err(QnhdError::Unauthorized) => return Err(HttpError::upstream_auth_required()),
        Err(e) => {
            tracing::warn!(%e, "failed to load posttypes");
            json!([])
        }
    };

    let departments = departments_res
        .ok()
        .and_then(|v| v.get("list").cloned())
        .unwrap_or_else(|| json!([]));
    let hot_tags = hot_tags_res
        .ok()
        .and_then(|v| v.get("list").cloned())
        .unwrap_or_else(|| json!([]));
    let rec_tag = rec_tag_res
        .ok()
        .and_then(|v| v.get("tag").cloned())
        .unwrap_or(Value::Null);

    Ok(Json(json!({
        "postTypes": post_types,
        "departments": departments,
        "hotTags": hot_tags,
        "recTag": rec_tag,
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostsListParams {
    #[serde(default)]
    pub board_type: i64,
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    #[serde(default = "default_search_mode")]
    pub search_mode: i64,
    #[serde(default)]
    pub etag: String,
    #[serde(default)]
    pub keyword: String,
    #[serde(default)]
    pub tag_id: String,
    #[serde(default)]
    pub department_id: String,
}

fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    15
}
fn default_search_mode() -> i64 {
    1
}

pub async fn list_posts(
    State(state): State<AppState>,
    Query(params): Query<PostsListParams>,
) -> AppResult<Json<Value>> {
    let query = PostQuery {
        r#type: params.board_type,
        page: params.page.max(1),
        page_size: params.page_size.clamp(1, 30),
        search_mode: params.search_mode,
        etag: params.etag,
        content: params.keyword,
        tag_id: params.tag_id,
        department_id: params.department_id,
    };

    let data = state
        .account
        .with_lake_token(|tok| {
            let c = state.qnhd.clone();
            let q = query.clone();
            async move { c.get_posts(&tok, &q).await }
        })
        .await
        .map_err(map_qnhd_error)?;

    Ok(Json(data))
}

pub async fn get_post_detail(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> AppResult<Json<Value>> {
    let remote = state
        .account
        .with_lake_token(|tok| {
            let c = state.qnhd.clone();
            async move { c.get_post_by_id(&tok, id).await }
        })
        .await;

    match remote {
        Ok(data) => {
            let post = data.get("post").cloned().unwrap_or(Value::Null);
            let is_fav = state.favorites.get("qnhd", id).await?.is_some();
            let saved_comments = state.favorites.list_comments_for_post(id).await?;
            Ok(Json(json!({
                "post": post,
                "isFavorite": is_fav,
                "offlineSnapshot": false,
                "savedComments": saved_comments,
            })))
        }
        Err(err) => {
            // Fallback to local favorite snapshot if post was deleted upstream or account is offline
            let saved_comments = state.favorites.list_comments_for_post(id).await?;
            if let Some(fav) = state.favorites.get("qnhd", id).await? {
                let fallback_post = if fav.snapshot.is_object()
                    && fav.snapshot.get("id").is_some()
                {
                    fav.snapshot
                } else {
                    json!({
                        "id": fav.post_id,
                        "type": fav.board_id,
                        "title": fav.title,
                        "content": fav.content,
                        "nickname": fav.author,
                        "image_urls": fav.images,
                        "created_at": fav.post_created_at,
                        "tag": if fav.tag_name.is_empty() { Value::Null } else { json!({ "name": fav.tag_name }) },
                    })
                };
                return Ok(Json(json!({
                    "post": fallback_post,
                    "isFavorite": true,
                    "offlineSnapshot": true,
                    "savedComments": saved_comments,
                    "upstreamError": err.to_string(),
                })));
            }
            if !saved_comments.is_empty() {
                let title = saved_comments[0].post_title.clone();
                return Ok(Json(json!({
                    "post": {
                        "id": id,
                        "type": 0,
                        "title": if title.is_empty() { format!("已归档评论所属帖子 #MP{}", id) } else { title },
                        "content": "（原帖已删除且未单独收藏主贴正文，下方为您手动珍藏的离线评论）",
                        "nickname": "离线归档",
                        "image_urls": [],
                    },
                    "isFavorite": false,
                    "offlineSnapshot": true,
                    "savedComments": saved_comments,
                    "upstreamError": err.to_string(),
                })));
            }
            Err(map_qnhd_error(err))
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloorsParams {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_floor_page_size")]
    pub page_size: u32,
    #[serde(default)]
    pub order: i64,
    #[serde(default)]
    pub only_owner: i64,
}

fn default_floor_page_size() -> u32 {
    10
}

pub async fn get_floors(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Query(params): Query<FloorsParams>,
) -> AppResult<Json<Value>> {
    let q = FloorQuery {
        post_id: id,
        page: params.page.max(1),
        page_size: params.page_size.clamp(1, 30),
        order: params.order,
        only_owner: params.only_owner,
    };

    let data = state
        .account
        .with_lake_token(|tok| {
            let c = state.qnhd.clone();
            let q = q.clone();
            async move { c.get_floors(&tok, &q).await }
        })
        .await
        .map_err(map_qnhd_error)?;

    Ok(Json(data))
}

#[derive(Debug, Deserialize)]
pub struct FloorRepliesParams {
    #[serde(default = "default_page")]
    pub page: u32,
}

pub async fn get_floor_replies(
    State(state): State<AppState>,
    Path(floor_id): Path<i64>,
    Query(params): Query<FloorRepliesParams>,
) -> AppResult<Json<Value>> {
    let page = params.page.max(1);
    let data = state
        .account
        .with_lake_token(|tok| {
            let c = state.qnhd.clone();
            async move { c.get_floor_replies(&tok, floor_id, page, 10).await }
        })
        .await
        .map_err(map_qnhd_error)?;
    Ok(Json(data))
}

pub async fn get_official_replies(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> AppResult<Json<Value>> {
    let data = state
        .account
        .with_lake_token(|tok| {
            let c = state.qnhd.clone();
            async move { c.get_official_replies(&tok, id).await }
        })
        .await
        .map_err(map_qnhd_error)?;
    Ok(Json(data))
}

#[derive(Debug, Deserialize)]
pub struct SearchTagsParams {
    pub name: String,
}

pub async fn search_tags(
    State(state): State<AppState>,
    Query(params): Query<SearchTagsParams>,
) -> AppResult<Json<Value>> {
    let name = params.name.trim().to_string();
    if name.is_empty() {
        return Ok(Json(json!({ "list": [] })));
    }
    let data = state
        .account
        .with_lake_token(|tok| {
            let c = state.qnhd.clone();
            let n = name.clone();
            async move { c.search_tags(&tok, &n).await }
        })
        .await
        .map_err(map_qnhd_error)?;
    Ok(Json(data))
}
