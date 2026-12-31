use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteItem {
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
    pub images: Vec<String>,
    pub snapshot: Value,
    pub post_created_at: String,
    pub favorited_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteInput {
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
    pub images: Vec<String>,
    #[serde(default)]
    pub snapshot: Value,
    #[serde(default)]
    pub post_created_at: String,
}

#[derive(Clone)]
pub struct FavoriteService {
    db: SqlitePool,
}

impl FavoriteService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    pub fn make_key(source: &str, post_id: i64) -> String {
        format!("{}:{}", source, post_id)
    }

    pub async fn count(&self) -> anyhow::Result<i64> {
        let total = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM favorites")
            .fetch_one(&self.db)
            .await?;
        Ok(total)
    }

    pub async fn list(
        &self,
        source: Option<&str>,
        keyword: Option<&str>,
        page: u32,
        page_size: u32,
    ) -> anyhow::Result<(Vec<FavoriteItem>, i64)> {
        let page = page.max(1);
        let page_size = page_size.clamp(1, 100);
        let offset = i64::from(page - 1) * i64::from(page_size);

        let src_filter = source.map(str::trim).filter(|s| !s.is_empty() && *s != "all");
        let kw_like = keyword
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s));

        let total = match (src_filter, &kw_like) {
            (Some(src), Some(kw)) => {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM favorites WHERE source = ? AND (title LIKE ? OR content LIKE ? OR author LIKE ? OR tag_name LIKE ?)",
                )
                .bind(src)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .fetch_one(&self.db)
                .await?
            }
            (Some(src), None) => {
                sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM favorites WHERE source = ?")
                    .bind(src)
                    .fetch_one(&self.db)
                    .await?
            }
            (None, Some(kw)) => {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM favorites WHERE title LIKE ? OR content LIKE ? OR author LIKE ? OR tag_name LIKE ?",
                )
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .fetch_one(&self.db)
                .await?
            }
            (None, None) => self.count().await?,
        };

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
            String,
            String,
            i64,
        );

        let rows: Vec<RowTuple> = match (src_filter, &kw_like) {
            (Some(src), Some(kw)) => {
                sqlx::query_as::<_, RowTuple>(
                    "SELECT item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
                     cover_image, images_json, snapshot_json, post_created_at, favorited_at \
                     FROM favorites WHERE source = ? AND (title LIKE ? OR content LIKE ? OR author LIKE ? OR tag_name LIKE ?) \
                     ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
                )
                .bind(src)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(i64::from(page_size))
                .bind(offset)
                .fetch_all(&self.db)
                .await?
            }
            (Some(src), None) => {
                sqlx::query_as::<_, RowTuple>(
                    "SELECT item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
                     cover_image, images_json, snapshot_json, post_created_at, favorited_at \
                     FROM favorites WHERE source = ? \
                     ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
                )
                .bind(src)
                .bind(i64::from(page_size))
                .bind(offset)
                .fetch_all(&self.db)
                .await?
            }
            (None, Some(kw)) => {
                sqlx::query_as::<_, RowTuple>(
                    "SELECT item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
                     cover_image, images_json, snapshot_json, post_created_at, favorited_at \
                     FROM favorites WHERE title LIKE ? OR content LIKE ? OR author LIKE ? OR tag_name LIKE ? \
                     ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
                )
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(i64::from(page_size))
                .bind(offset)
                .fetch_all(&self.db)
                .await?
            }
            (None, None) => {
                sqlx::query_as::<_, RowTuple>(
                    "SELECT item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
                     cover_image, images_json, snapshot_json, post_created_at, favorited_at \
                     FROM favorites ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
                )
                .bind(i64::from(page_size))
                .bind(offset)
                .fetch_all(&self.db)
                .await?
            }
        };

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
                    images_json,
                    snapshot_json,
                    post_created_at,
                    favorited_at,
                )| FavoriteItem {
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
                    images: serde_json::from_str(&images_json).unwrap_or_default(),
                    snapshot: serde_json::from_str(&snapshot_json).unwrap_or(Value::Null),
                    post_created_at,
                    favorited_at,
                },
            )
            .collect();

        Ok((items, total))
    }

    pub async fn get(&self, source: &str, post_id: i64) -> anyhow::Result<Option<FavoriteItem>> {
        let key = Self::make_key(source, post_id);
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
            String,
            String,
            i64,
        );
        let row = sqlx::query_as::<_, RowTuple>(
            "SELECT item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
             cover_image, images_json, snapshot_json, post_created_at, favorited_at \
             FROM favorites WHERE item_key = ?",
        )
        .bind(&key)
        .fetch_optional(&self.db)
        .await?;

        Ok(row.map(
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
                images_json,
                snapshot_json,
                post_created_at,
                favorited_at,
            )| FavoriteItem {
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
                images: serde_json::from_str(&images_json).unwrap_or_default(),
                snapshot: serde_json::from_str(&snapshot_json).unwrap_or(Value::Null),
                post_created_at,
                favorited_at,
            },
        ))
    }

    pub async fn all_keys(&self) -> anyhow::Result<Vec<String>> {
        let rows = sqlx::query_scalar::<_, String>("SELECT item_key FROM favorites")
            .fetch_all(&self.db)
            .await?;
        Ok(rows)
    }

    pub async fn upsert(&self, input: FavoriteInput) -> anyhow::Result<FavoriteItem> {
        let item_key = Self::make_key(&input.source, input.post_id);
        let favorited_at = Utc::now().timestamp_millis();
        let images_json = serde_json::to_string(&input.images)?;
        let snapshot_json = serde_json::to_string(&input.snapshot)?;
        let cover_image = if input.cover_image.is_empty() {
            input.images.first().cloned().unwrap_or_default()
        } else {
            input.cover_image
        };

        sqlx::query(
            "INSERT INTO favorites (item_key, source, post_id, board_id, board_name, title, content, author, tag_name, \
             cover_image, images_json, snapshot_json, post_created_at, favorited_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(item_key) DO UPDATE SET \
             board_id = excluded.board_id, board_name = excluded.board_name, \
             title = excluded.title, content = excluded.content, author = excluded.author, \
             tag_name = excluded.tag_name, cover_image = excluded.cover_image, \
             images_json = excluded.images_json, snapshot_json = excluded.snapshot_json, \
             post_created_at = excluded.post_created_at, favorited_at = excluded.favorited_at",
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
        .bind(&cover_image)
        .bind(&images_json)
        .bind(&snapshot_json)
        .bind(&input.post_created_at)
        .bind(favorited_at)
        .execute(&self.db)
        .await?;

        Ok(FavoriteItem {
            item_key,
            source: input.source,
            post_id: input.post_id,
            board_id: input.board_id,
            board_name: input.board_name,
            title: input.title,
            content: input.content,
            author: input.author,
            tag_name: input.tag_name,
            cover_image,
            images: input.images,
            snapshot: input.snapshot,
            post_created_at: input.post_created_at,
            favorited_at,
        })
    }

    pub async fn remove(&self, source: &str, post_id: i64) -> anyhow::Result<()> {
        let key = Self::make_key(source, post_id);
        sqlx::query("DELETE FROM favorites WHERE item_key = ?")
            .bind(&key)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    pub async fn clear(&self) -> anyhow::Result<()> {
        sqlx::query("DELETE FROM favorites")
            .execute(&self.db)
            .await?;
        Ok(())
    }
}
