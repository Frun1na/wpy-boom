use chrono::Utc;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use std::path::PathBuf;
use tokio::fs;

#[derive(Clone)]
pub struct ImageCacheService {
    db: SqlitePool,
    cache_dir: PathBuf,
    max_bytes: i64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub file_count: i64,
    pub total_bytes: i64,
    pub max_bytes: i64,
}

impl ImageCacheService {
    pub async fn new(db: SqlitePool, cache_dir: PathBuf, max_mb: u64) -> anyhow::Result<Self> {
        fs::create_dir_all(&cache_dir).await?;
        Ok(Self {
            db,
            cache_dir,
            max_bytes: (max_mb.max(32) as i64) * 1024 * 1024,
        })
    }

    pub async fn get(&self, cache_key: &str) -> anyhow::Result<Option<(Vec<u8>, String)>> {
        let row = sqlx::query_as::<_, (String, String)>(
            "SELECT file_name, content_type FROM image_cache WHERE cache_key = ?",
        )
        .bind(cache_key)
        .fetch_optional(&self.db)
        .await?;

        let Some((file_name, content_type)) = row else {
            return Ok(None);
        };

        let path = self.cache_dir.join(&file_name);
        match fs::read(&path).await {
            Ok(bytes) => {
                let now = Utc::now().timestamp_millis();
                let _ = sqlx::query(
                    "UPDATE image_cache SET last_accessed_at = ? WHERE cache_key = ?",
                )
                .bind(now)
                .bind(cache_key)
                .execute(&self.db)
                .await;
                Ok(Some((bytes, content_type)))
            }
            Err(_) => {
                let _ = sqlx::query("DELETE FROM image_cache WHERE cache_key = ?")
                    .bind(cache_key)
                    .execute(&self.db)
                    .await;
                Ok(None)
            }
        }
    }

    pub async fn put(
        &self,
        cache_key: &str,
        bytes: &[u8],
        content_type: &str,
    ) -> anyhow::Result<()> {
        let file_name = hash_key(cache_key);
        let path = self.cache_dir.join(&file_name);
        fs::write(&path, bytes).await?;

        let now = Utc::now().timestamp_millis();
        let size_bytes = bytes.len() as i64;
        sqlx::query(
            "INSERT INTO image_cache (cache_key, file_name, content_type, size_bytes, last_accessed_at, created_at) \
             VALUES (?, ?, ?, ?, ?, ?) \
             ON CONFLICT(cache_key) DO UPDATE SET \
             file_name = excluded.file_name, content_type = excluded.content_type, \
             size_bytes = excluded.size_bytes, last_accessed_at = excluded.last_accessed_at",
        )
        .bind(cache_key)
        .bind(&file_name)
        .bind(content_type)
        .bind(size_bytes)
        .bind(now)
        .bind(now)
        .execute(&self.db)
        .await?;

        self.evict_if_needed().await?;
        Ok(())
    }

    pub async fn stats(&self) -> anyhow::Result<CacheStats> {
        let (count, total) = sqlx::query_as::<_, (i64, i64)>(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM image_cache",
        )
        .fetch_one(&self.db)
        .await?;
        Ok(CacheStats {
            file_count: count,
            total_bytes: total,
            max_bytes: self.max_bytes,
        })
    }

    pub async fn clear(&self) -> anyhow::Result<()> {
        let files = sqlx::query_scalar::<_, String>("SELECT file_name FROM image_cache")
            .fetch_all(&self.db)
            .await?;
        for f in files {
            let _ = fs::remove_file(self.cache_dir.join(f)).await;
        }
        sqlx::query("DELETE FROM image_cache")
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn evict_if_needed(&self) -> anyhow::Result<()> {
        let stats = self.stats().await?;
        if stats.total_bytes <= self.max_bytes {
            return Ok(());
        }
        let target = self.max_bytes / 2;
        let mut current = stats.total_bytes;

        let victims = sqlx::query_as::<_, (String, String, i64)>(
            "SELECT cache_key, file_name, size_bytes FROM image_cache ORDER BY last_accessed_at ASC LIMIT 200",
        )
        .fetch_all(&self.db)
        .await?;

        for (key, file_name, size) in victims {
            if current <= target {
                break;
            }
            let _ = fs::remove_file(self.cache_dir.join(&file_name)).await;
            let _ = sqlx::query("DELETE FROM image_cache WHERE cache_key = ?")
                .bind(&key)
                .execute(&self.db)
                .await;
            current -= size;
        }
        Ok(())
    }
}

fn hash_key(key: &str) -> String {
    let digest = Sha256::digest(key.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}
