use crate::{
    config::AppConfig,
    service::{
        access_gate::AccessGateService, account::AccountService, favorites::FavoriteService,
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
        let history = HistoryService::new(db.clone());
        let image_cache =
            ImageCacheService::new(db.clone(), config.cache_dir(), config.cache_max_mb).await?;
        let access_gate = AccessGateService::new(config.access_password.clone());

        account.start_background_tasks();

        Ok(Self {
            config: Arc::new(config),
            db,
            qnhd,
            account,
            favorites,
            history,
            image_cache,
            access_gate,
        })
    }
}
