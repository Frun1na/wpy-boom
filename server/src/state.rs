use crate::{
    config::AppConfig,
    service::{
        access_gate::AccessGateService, account::AccountService,
        favorite_media::FavoriteMediaService, favorites::FavoriteService,
        history::HistoryService, image_cache::ImageCacheService,
    },
    upstream::qnhd::QnhdClient,
};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
    SqlitePool,
};
use std::str::FromStr;
use std::sync::Arc;
use tokio::fs;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub db: SqlitePool,
    pub qnhd: QnhdClient,
    pub account: Arc<AccountService>,
    pub favorites: FavoriteService,
    pub favorite_media: FavoriteMediaService,
    pub history: HistoryService,
    pub image_cache: ImageCacheService,
    pub access_gate: AccessGateService,
}

impl AppState {
    pub async fn init(config: AppConfig) -> anyhow::Result<Self> {
        fs::create_dir_all(&config.data_dir).await?;
        let db_path = config.db_path();
        let db_url = format!("sqlite://{}", db_path.display());

        let connect_options = SqliteConnectOptions::from_str(&db_url)?
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .busy_timeout(std::time::Duration::from_secs(5));

        let db = SqlitePoolOptions::new()
            .max_connections(5)
            .connect_with(connect_options)
            .await?;

        sqlx::migrate!("./migrations").run(&db).await?;

        let qnhd = QnhdClient::new(config.qnhd_base_url.clone(), config.qnhd_pic_base_url.clone())?;
        let account = Arc::new(AccountService::new(db.clone(), qnhd.clone()).await?);
        let favorites = FavoriteService::new(db.clone());
        let favorite_media =
            FavoriteMediaService::new(db.clone(), config.favorite_media_dir()).await?;
        let history = HistoryService::new(db.clone());
        let image_cache =
            ImageCacheService::new(db.clone(), config.cache_dir(), config.cache_max_mb).await?;
        let access_gate = AccessGateService::new(config.access_password.clone());

        match favorites.consolidate_legacy_sub_floors(&favorite_media).await {
            Ok(merged) if merged > 0 => {
                tracing::info!(merged, "已将历史单独收藏的楼中楼合并到所属顶层评论");
            }
            Err(err) => {
                tracing::warn!(%err, "合并历史楼中楼收藏时出错");
            }
            _ => {}
        }

        account.start_background_tasks();

        let state = Self {
            config: Arc::new(config),
            db,
            qnhd,
            account,
            favorites,
            favorite_media,
            history,
            image_cache,
            access_gate,
        };

        // Backfill permanent favorite_media for any previously saved favorites & comments (including sub-floors)
        let backfill_state = state.clone();
        tokio::spawn(async move {
            if let Ok(entries) = backfill_state.favorites.all_post_images().await {
                for (post_id, images) in entries {
                    if !images.is_empty() {
                        crate::api::favorites::spawn_archive_images(
                            backfill_state.clone(),
                            format!("post:qnhd:{}", post_id),
                            images,
                        );
                    }
                }
            }
            if let Ok(comments) = backfill_state.favorites.all_comment_snapshots().await {
                for (comment_key, image_url, snapshot) in comments {
                    let images =
                        crate::api::favorites::collect_comment_images(&image_url, &snapshot);
                    if !images.is_empty() {
                        crate::api::favorites::spawn_archive_images(
                            backfill_state.clone(),
                            format!("comment:{}", comment_key),
                            images,
                        );
                    }
                }
            }
        });

        Ok(state)
    }
}
