use chrono::Utc;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use std::path::PathBuf;
use tokio::fs;

#[derive(Clone)]
pub struct FavoriteMediaService {
    db: SqlitePool,
    media_dir: PathBuf,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteMediaStats {
    pub file_count: i64,
    pub total_bytes: i64,
}

impl FavoriteMediaService {
    pub async fn new(db: SqlitePool, media_dir: PathBuf) -> anyhow::Result<Self> {
        fs::create_dir_all(&media_dir).await?;
        Ok(Self { db, media_dir })
    }

    pub fn canonical_qnhd_key(raw: &str) -> Option<(String, String)> {
        let filename = extract_qnhd_filename(raw);
        if filename.is_empty() {
            return None;
        }
        Some((format!("qnhd:origin:{}", filename), filename))
    }

    pub async fn get(&self, media_key: &str) -> anyhow::Result<Option<(Vec<u8>, String)>> {
        let row = sqlx::query_as::<_, (String, String)>(
            "SELECT file_name, content_type FROM favorite_media WHERE media_key = ?",
        )
        .bind(media_key)
        .fetch_optional(&self.db)
        .await?;

        let Some((file_name, content_type)) = row else {
            return Ok(None);
        };

        let path = self.media_dir.join(&file_name);
        match fs::read(&path).await {
            Ok(bytes) => Ok(Some((bytes, content_type))),
            Err(_) => {
                let _ = sqlx::query("DELETE FROM favorite_media WHERE media_key = ?")
                    .bind(media_key)
                    .execute(&self.db)
                    .await;
                Ok(None)
            }
        }
    }

    pub async fn has_media(&self, media_key: &str) -> anyhow::Result<bool> {
        let row = sqlx::query_scalar::<_, String>(
            "SELECT file_name FROM favorite_media WHERE media_key = ?",
        )
        .bind(media_key)
        .fetch_optional(&self.db)
        .await?;

        if let Some(file_name) = row {
            Ok(self.media_dir.join(file_name).exists())
        } else {
            Ok(false)
        }
    }

    pub async fn link_ref(&self, owner_key: &str, media_key: &str) -> anyhow::Result<()> {
        sqlx::query(
            "INSERT OR IGNORE INTO favorite_media_refs (owner_key, media_key) VALUES (?, ?)",
        )
        .bind(owner_key)
        .bind(media_key)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    pub async fn copy_owner_refs(&self, from_owner: &str, to_owner: &str) -> anyhow::Result<()> {
        sqlx::query(
            "INSERT OR IGNORE INTO favorite_media_refs (owner_key, media_key) \
             SELECT ?, media_key FROM favorite_media_refs WHERE owner_key = ?",
        )
        .bind(to_owner)
        .bind(from_owner)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    pub async fn put_and_link(
        &self,
        owner_key: &str,
        media_key: &str,
        bytes: &[u8],
        content_type: &str,
    ) -> anyhow::Result<()> {
        let file_name = hash_key(media_key);
        let path = self.media_dir.join(&file_name);
        fs::write(&path, bytes).await?;

        let now = Utc::now().timestamp_millis();
        let size_bytes = bytes.len() as i64;
        sqlx::query(
            "INSERT INTO favorite_media (media_key, file_name, content_type, size_bytes, created_at) \
             VALUES (?, ?, ?, ?, ?) \
             ON CONFLICT(media_key) DO UPDATE SET \
             file_name = excluded.file_name, content_type = excluded.content_type, \
             size_bytes = excluded.size_bytes",
        )
        .bind(media_key)
        .bind(&file_name)
        .bind(content_type)
        .bind(size_bytes)
        .bind(now)
        .execute(&self.db)
        .await?;

        self.link_ref(owner_key, media_key).await?;
        Ok(())
    }

    pub async fn release_owner(&self, owner_key: &str) -> anyhow::Result<()> {
        sqlx::query("DELETE FROM favorite_media_refs WHERE owner_key = ?")
            .bind(owner_key)
            .execute(&self.db)
            .await?;
        self.gc_orphans().await
    }

    pub async fn release_owners_by_prefix(&self, prefix: &str) -> anyhow::Result<()> {
        let pattern = format!("{}%", prefix);
        sqlx::query("DELETE FROM favorite_media_refs WHERE owner_key LIKE ?")
            .bind(&pattern)
            .execute(&self.db)
            .await?;
        self.gc_orphans().await
    }

    pub async fn gc_orphans(&self) -> anyhow::Result<()> {
        let orphans = sqlx::query_as::<_, (String, String)>(
            "SELECT fm.media_key, fm.file_name FROM favorite_media fm \
             LEFT JOIN favorite_media_refs r ON r.media_key = fm.media_key \
             WHERE r.media_key IS NULL",
        )
        .fetch_all(&self.db)
        .await?;

        for (media_key, file_name) in orphans {
            let _ = fs::remove_file(self.media_dir.join(&file_name)).await;
            let _ = sqlx::query("DELETE FROM favorite_media WHERE media_key = ?")
                .bind(&media_key)
                .execute(&self.db)
                .await;
        }
        Ok(())
    }

    pub async fn stats(&self) -> anyhow::Result<FavoriteMediaStats> {
        let (count, total) = sqlx::query_as::<_, (i64, i64)>(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM favorite_media",
        )
        .fetch_one(&self.db)
        .await?;
        Ok(FavoriteMediaStats {
            file_count: count,
            total_bytes: total,
        })
    }
}

pub fn extract_qnhd_filename(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if !trimmed.contains('/') {
        return trimmed.to_string();
    }
    trimmed
        .split('?')
        .next()
        .unwrap_or(trimmed)
        .rsplit('/')
        .next()
        .unwrap_or("")
        .to_string()
}

fn hash_key(key: &str) -> String {
    let digest = Sha256::digest(key.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}
