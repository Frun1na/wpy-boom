use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub item_key: String,
    pub source: String,
    pub post_id: i64,
    pub board_id: i64,
    pub board_name: String,
    pub title: String,
    pub content: String,
    pub author: String,
    pub tag_name: String,
    pub cover_image: String,
    pub post_created_at: String,
    pub last_read_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryInput {
    pub source: String,
    pub post_id: i64,
    #[serde(default)]
    pub board_id: i64,
    #[serde(default)]
    pub board_name: String,
    pub title: String,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub tag_name: String,
    #[serde(default)]
    pub cover_image: String,
    #[serde(default)]
    pub post_created_at: String,
}

#[derive(Clone)]
pub struct HistoryService {
    db: SqlitePool,
}

impl HistoryService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    pub async fn count(&self) -> anyhow::Result<i64> {
        let total = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM reading_history")
            .fetch_one(&self.db)
            .await?;
        Ok(total)
    }

    pub async fn list(&self, page: u32, page_size: u32) -> anyhow::Result<(Vec<HistoryItem>, i64)> {
        let page = page.max(1);
        let page_size = page_size.clamp(1, 100);
        let offset = i64::from(page - 1) * i64::from(page_size);
        let total = self.count().await?;

        type RowTuple = (
            String,
            String,
            i64,
            i64,
            String,
            String,
            String,
            String,
            String,
            String,
            String,
            i64,
        );
        let rows = sqlx::query_as::<_, RowTuple>(
            "SELECT item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
             cover_image, post_created_at, last_read_at \
             FROM reading_history ORDER BY last_read_at DESC LIMIT ? OFFSET ?",
        )
        .bind(i64::from(page_size))
        .bind(offset)
        .fetch_all(&self.db)
        .await?;

        let items = rows
            .into_iter()
            .map(
                |(
                    item_key,
                    source,
                    post_id,
                    board_id,
                    board_name,
                    title,
                    content,
                    author,
                    tag_name,
                    cover_image,
                    post_created_at,
                    last_read_at,
                )| HistoryItem {
                    item_key,
                    source,
                    post_id,
                    board_id,
                    board_name,
                    title,
                    content,
                    author,
                    tag_name,
                    cover_image,
                    post_created_at,
                    last_read_at,
                },
            )
            .collect();

        Ok((items, total))
    }

    pub async fn upsert(&self, input: HistoryInput) -> anyhow::Result<HistoryItem> {
        let item_key = format!("{}:{}", input.source, input.post_id);
        let last_read_at = Utc::now().timestamp_millis();

        sqlx::query(
            "INSERT INTO reading_history (item_key, source, post_id, board_id, board_name, title, content, author, \
             tag_name, cover_image, post_created_at, last_read_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(item_key) DO UPDATE SET \
             board_id = excluded.board_id, board_name = excluded.board_name, \
             title = excluded.title, content = excluded.content, author = excluded.author, \
             tag_name = excluded.tag_name, cover_image = excluded.cover_image, \
             post_created_at = excluded.post_created_at, last_read_at = excluded.last_read_at",
        )
        .bind(&item_key)
        .bind(&input.source)
        .bind(input.post_id)
        .bind(input.board_id)
        .bind(&input.board_name)
        .bind(&input.title)
        .bind(&input.content)
        .bind(&input.author)
        .bind(&input.tag_name)
        .bind(&input.cover_image)
        .bind(&input.post_created_at)
        .bind(last_read_at)
        .execute(&self.db)
        .await?;

        Ok(HistoryItem {
            item_key,
            source: input.source,
            post_id: input.post_id,
            board_id: input.board_id,
            board_name: input.board_name,
            title: input.title,
            content: input.content,
            author: input.author,
            tag_name: input.tag_name,
            cover_image: input.cover_image,
            post_created_at: input.post_created_at,
            last_read_at,
        })
    }

    pub async fn remove_many(&self, keys: &[String]) -> anyhow::Result<()> {
        for key in keys {
            sqlx::query("DELETE FROM reading_history WHERE item_key = ?")
                .bind(key)
                .execute(&self.db)
                .await?;
        }
        Ok(())
    }

    pub async fn clear(&self) -> anyhow::Result<()> {
        sqlx::query("DELETE FROM reading_history")
            .execute(&self.db)
            .await?;
        Ok(())
    }
}
