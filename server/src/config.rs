use axum::http::{HeaderValue, Method};
use std::{env, path::PathBuf};
use tower_http::cors::{Any, CorsLayer};

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub static_dir: PathBuf,
    pub cache_max_mb: u64,
    pub qnhd_base_url: String,
    pub qnhd_pic_base_url: String,
    pub access_password: Option<String>,
    pub cors_origins: Vec<String>,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let host = env::var("VBY_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = env::var("VBY_PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3000);
        let data_dir = env::var("VBY_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./data"));
        let static_dir = env::var("VBY_STATIC_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./static"));
        let cache_max_mb = env::var("VBY_CACHE_MAX_MB")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(1024);
        let qnhd_base_url = env::var("VBY_QNHD_BASE_URL")
            .unwrap_or_else(|_| "https://qnhd.twt.edu.cn/api/v1/f/".to_string());
        let qnhd_pic_base_url = env::var("VBY_QNHD_PIC_BASE_URL")
            .unwrap_or_else(|_| "https://qnhdpic.twt.edu.cn/".to_string());
        let access_password = env::var("VBY_ACCESS_PASSWORD")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let cors_origins = env::var("VBY_CORS_ORIGINS")
            .ok()
            .map(|raw| {
                raw.split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();

        Self {
            host,
            port,
            data_dir,
            static_dir,
            cache_max_mb,
            qnhd_base_url,
            qnhd_pic_base_url,
            access_password,
            cors_origins,
        }
    }

    pub fn db_path(&self) -> PathBuf {
        self.data_dir.join("app.db")
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.data_dir.join("cache").join("images")
    }

    pub fn favorite_media_dir(&self) -> PathBuf {
        self.data_dir.join("favorites_media")
    }

    pub fn cors_layer(&self) -> anyhow::Result<Option<CorsLayer>> {
        if self.cors_origins.is_empty() {
            return Ok(None);
        }
        let mut origins = Vec::with_capacity(self.cors_origins.len());
        for origin in &self.cors_origins {
            origins.push(HeaderValue::from_str(origin)?);
        }
        Ok(Some(
            CorsLayer::new()
                .allow_origin(origins)
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::DELETE,
                    Method::OPTIONS,
                ])
                .allow_headers(Any),
        ))
    }
}
