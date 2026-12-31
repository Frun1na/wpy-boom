use crate::{api, error::HttpError, state::AppState};
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderValue, Request, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use tower_http::{
    compression::CompressionLayer,
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};

pub fn build(state: AppState) -> anyhow::Result<Router> {
    let static_dir = state.config.static_dir.clone();
    let index_file = static_dir.join("index.html");
    let static_service = ServeDir::new(&static_dir).fallback(ServeFile::new(index_file));

    let api_router = api::routes()
        .fallback(api_not_found)
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            access_gate_middleware,
        ));

    let mut app = Router::new()
        .nest("/api", api_router)
        .route("/health", get(health_check))
        .fallback_service(static_service)
        .with_state(state.clone())
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024))
        .layer(middleware::from_fn(static_cache_control));

    if let Some(cors) = state.config.cors_layer()? {
        app = app.layer(cors);
    }

    Ok(app)
}

async fn access_gate_middleware(
    State(state): State<AppState>,
    request: Request<Body>,
    next: Next,
) -> Response {
    if !state.access_gate.enabled() {
        return next.run(request).await;
    }

    let path = request.uri().path();
    if path == "/auth/config" || path == "/auth/login" {
        return next.run(request).await;
    }

    let header_token = request
        .headers()
        .get("x-access-token")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let cookie_token = extract_cookie(request.headers(), "vby_access_token");
    let candidate = header_token.or(cookie_token);

    if state.access_gate.verify_token(candidate.as_deref()) {
        return next.run(request).await;
    }

    HttpError::with_code(
        StatusCode::UNAUTHORIZED,
        "ACCESS_GATE_REQUIRED",
        "需要通过访问密码验证",
    )
    .into_response()
}

fn extract_cookie(headers: &axum::http::HeaderMap, name: &str) -> Option<String> {
    let raw = headers.get(header::COOKIE)?.to_str().ok()?;
    for pair in raw.split(';') {
        let mut parts = pair.trim().splitn(2, '=');
        if parts.next()? == name {
            return parts.next().map(str::to_string);
        }
    }
    None
}

async fn static_cache_control(request: Request<Body>, next: Next) -> Response {
    let path = request.uri().path().to_string();
    let mut response = next.run(request).await;

    if response.headers().contains_key(header::CACHE_CONTROL) {
        return response;
    }

    let is_html = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("text/html"));

    let value = if path.starts_with("/api/") || path == "/health" {
        None
    } else if is_html {
        Some("no-cache")
    } else if path.starts_with("/assets/") {
        Some("public, max-age=31536000, immutable")
    } else {
        Some("no-cache")
    };

    if let Some(val) = value {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static(val));
    }

    response
}

async fn health_check() -> &'static str {
    "OK"
}

async fn api_not_found() -> impl IntoResponse {
    HttpError::not_found("API 路由不存在")
}
