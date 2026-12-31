use crate::{error::HttpError, state::AppState};
use axum::{
    extract::State,
    http::{header, HeaderValue},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthConfigResponse {
    pub enabled: bool,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub password: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
}

pub async fn config(State(state): State<AppState>) -> Json<AuthConfigResponse> {
    Json(AuthConfigResponse {
        enabled: state.access_gate.enabled(),
    })
}

pub async fn login(
    State(state): State<AppState>,
    Json(payload): Json<LoginRequest>,
) -> Result<impl IntoResponse, HttpError> {
    if !state.access_gate.verify_password(&payload.password) {
        return Err(HttpError::unauthorized("访问密码不正确"));
    }
    let token = state.access_gate.session_token().map(str::to_string);
    let mut resp = Json(LoginResponse {
        ok: true,
        token: token.clone(),
    })
    .into_response();

    if let Some(tok) = token {
        let cookie = format!(
            "vby_access_token={}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000",
            tok
        );
        if let Ok(val) = HeaderValue::from_str(&cookie) {
            resp.headers_mut().insert(header::SET_COOKIE, val);
        }
    }
    Ok(resp)
}
