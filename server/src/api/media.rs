use crate::{
    error::{AppResult, HttpError},
    service::favorite_media::extract_qnhd_filename,
    state::AppState,
};
use axum::{
    extract::{Path, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};

pub async fn get_qnhd_media(
    State(state): State<AppState>,
    Path((kind, path)): Path<(String, String)>,
) -> AppResult<Response> {
    if !matches!(kind.as_str(), "origin" | "thumb" | "static" | "raw") {
        return Err(HttpError::bad_request("无效的媒体类型"));
    }
    if path.contains("..") {
        return Err(HttpError::bad_request("非法路径"));
    }

    // 1. Always serve favorited images directly from permanent storage (never consumes LRU cache)
    if matches!(kind.as_str(), "origin" | "thumb") {
        let filename = extract_qnhd_filename(&path);
        if !filename.is_empty() {
            let fav_key = format!("qnhd:origin:{}", filename);
            if let Some((bytes, content_type)) = state.favorite_media.get(&fav_key).await? {
                return Ok(image_response(bytes, &content_type));
            }
        }
    }

    // 2. Normal browsing LRU cache
    let cache_key = format!("qnhd:{}:{}", kind, path);
    if let Some((bytes, content_type)) = state.image_cache.get(&cache_key).await? {
        return Ok(image_response(bytes, &content_type));
    }

    // 3. Upstream fetch & cache into LRU
    let token = state.account.current_lake_token().await;
    let (bytes, content_type) = state
        .qnhd
        .fetch_image_bytes(&kind, &path, token.as_deref())
        .await
        .map_err(|e| HttpError::bad_gateway(e.to_string()))?;

    let _ = state.image_cache.put(&cache_key, &bytes, &content_type).await;
    Ok(image_response(bytes, &content_type))
}

fn image_response(bytes: Vec<u8>, content_type: &str) -> Response {
    let mut resp = (StatusCode::OK, bytes).into_response();
    if let Ok(ct) = HeaderValue::from_str(content_type) {
        resp.headers_mut().insert(header::CONTENT_TYPE, ct);
    }
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    resp
}
