use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;
use std::collections::HashMap;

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
    pub saved_comment_count: i64,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteCommentItem {
    pub comment_key: String,
    pub post_id: i64,
    pub comment_id: i64,
    pub kind: String,
    pub parent_floor_id: i64,
    pub author: String,
    pub content: String,
    pub image_url: String,
    pub reply_to_name: String,
    pub is_owner: bool,
    pub like_count: i64,
    pub created_at: String,
    pub post_title: String,
    pub snapshot: Value,
    pub favorited_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteCommentInput {
    pub comment_key: String,
    pub post_id: i64,
    #[serde(default)]
    pub comment_id: i64,
    #[serde(default = "default_comment_kind")]
    pub kind: String,
    #[serde(default)]
    pub parent_floor_id: i64,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub image_url: String,
    #[serde(default)]
    pub reply_to_name: String,
    #[serde(default)]
    pub is_owner: bool,
    #[serde(default)]
    pub like_count: i64,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub post_title: String,
    #[serde(default)]
    pub snapshot: Value,
}

fn default_comment_kind() -> String {
    "floor".to_string()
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

    pub async fn count_comments(&self) -> anyhow::Result<i64> {
        let total = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM favorite_comments")
            .fetch_one(&self.db)
            .await?;
        Ok(total)
    }

    pub async fn all_post_images(&self) -> anyhow::Result<Vec<(i64, Vec<String>)>> {
        let rows = sqlx::query_as::<_, (i64, String)>(
            "SELECT post_id, images_json FROM favorites WHERE source = 'qnhd'",
        )
        .fetch_all(&self.db)
        .await?;
        Ok(rows
            .into_iter()
            .map(|(id, raw)| (id, serde_json::from_str::<Vec<String>>(&raw).unwrap_or_default()))
            .collect())
    }

    async fn comment_counts_map(&self) -> anyhow::Result<HashMap<i64, i64>> {
        let rows = sqlx::query_as::<_, (i64, i64)>(
            "SELECT post_id, COUNT(*) FROM favorite_comments GROUP BY post_id",
        )
        .fetch_all(&self.db)
        .await?;
        Ok(rows.into_iter().collect())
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

        let src_filter = source
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "all");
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

        let comment_counts = self.comment_counts_map().await.unwrap_or_default();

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
                    saved_comment_count: *comment_counts.get(&post_id).unwrap_or(&0),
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

        let comment_cnt = sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM favorite_comments WHERE post_id = ?",
        )
        .bind(post_id)
        .fetch_one(&self.db)
        .await
        .unwrap_or(0);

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
                saved_comment_count: comment_cnt,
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

        let comment_cnt = sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM favorite_comments WHERE post_id = ?",
        )
        .bind(input.post_id)
        .fetch_one(&self.db)
        .await
        .unwrap_or(0);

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
            saved_comment_count: comment_cnt,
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

    // ---- Favorite Comments ----

    pub async fn all_comment_keys(&self) -> anyhow::Result<Vec<String>> {
        let rows = sqlx::query_scalar::<_, String>("SELECT comment_key FROM favorite_comments")
            .fetch_all(&self.db)
            .await?;
        Ok(rows)
    }

    pub async fn list_comments_for_post(
        &self,
        post_id: i64,
    ) -> anyhow::Result<Vec<FavoriteCommentItem>> {
        let (items, _) = self.list_comments(Some(post_id), None, 1, 200).await?;
        Ok(items)
    }

    pub async fn list_comments(
        &self,
        post_id: Option<i64>,
        keyword: Option<&str>,
        page: u32,
        page_size: u32,
    ) -> anyhow::Result<(Vec<FavoriteCommentItem>, i64)> {
        let page = page.max(1);
        let page_size = page_size.clamp(1, 200);
        let offset = i64::from(page - 1) * i64::from(page_size);
        let kw_like = keyword
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s));

        let total = match (post_id, &kw_like) {
            (Some(pid), Some(kw)) => {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM favorite_comments WHERE post_id = ? AND (content LIKE ? OR author LIKE ? OR post_title LIKE ? OR snapshot_json LIKE ?)",
                )
                .bind(pid)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .fetch_one(&self.db)
                .await?
            }
            (Some(pid), None) => {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM favorite_comments WHERE post_id = ?",
                )
                .bind(pid)
                .fetch_one(&self.db)
                .await?
            }
            (None, Some(kw)) => {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM favorite_comments WHERE content LIKE ? OR author LIKE ? OR post_title LIKE ? OR snapshot_json LIKE ?",
                )
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .fetch_one(&self.db)
                .await?
            }
            (None, None) => self.count_comments().await?,
        };

        type CommentRow = (
            String,
            i64,
            i64,
            String,
            i64,
            String,
            String,
            String,
            String,
            i64,
            i64,
            String,
            String,
            String,
            i64,
        );

        let rows: Vec<CommentRow> = match (post_id, &kw_like) {
            (Some(pid), Some(kw)) => {
                sqlx::query_as::<_, CommentRow>(
                    "SELECT comment_key, post_id, comment_id, kind, parent_floor_id, author, content, image_url, \
                     reply_to_name, is_owner, like_count, created_at, post_title, snapshot_json, favorited_at \
                     FROM favorite_comments WHERE post_id = ? AND (content LIKE ? OR author LIKE ? OR post_title LIKE ? OR snapshot_json LIKE ?) \
                     ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
                )
                .bind(pid)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(kw)
                .bind(i64::from(page_size))
                .bind(offset)
                .fetch_all(&self.db)
                .await?
            }
            (Some(pid), None) => {
                sqlx::query_as::<_, CommentRow>(
                    "SELECT comment_key, post_id, comment_id, kind, parent_floor_id, author, content, image_url, \
                     reply_to_name, is_owner, like_count, created_at, post_title, snapshot_json, favorited_at \
                     FROM favorite_comments WHERE post_id = ? \
                     ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
                )
                .bind(pid)
                .bind(i64::from(page_size))
                .bind(offset)
                .fetch_all(&self.db)
                .await?
            }
            (None, Some(kw)) => {
                sqlx::query_as::<_, CommentRow>(
                    "SELECT comment_key, post_id, comment_id, kind, parent_floor_id, author, content, image_url, \
                     reply_to_name, is_owner, like_count, created_at, post_title, snapshot_json, favorited_at \
                     FROM favorite_comments WHERE content LIKE ? OR author LIKE ? OR post_title LIKE ? OR snapshot_json LIKE ? \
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
                sqlx::query_as::<_, CommentRow>(
                    "SELECT comment_key, post_id, comment_id, kind, parent_floor_id, author, content, image_url, \
                     reply_to_name, is_owner, like_count, created_at, post_title, snapshot_json, favorited_at \
                     FROM favorite_comments ORDER BY favorited_at DESC LIMIT ? OFFSET ?",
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
                    comment_key,
                    post_id,
                    comment_id,
                    kind,
                    parent_floor_id,
                    author,
                    content,
                    image_url,
                    reply_to_name,
                    is_owner,
                    like_count,
                    created_at,
                    post_title,
                    snapshot_json,
                    favorited_at,
                )| FavoriteCommentItem {
                    comment_key,
                    post_id,
                    comment_id,
                    kind,
                    parent_floor_id,
                    author,
                    content,
                    image_url,
                    reply_to_name,
                    is_owner: is_owner != 0,
                    like_count,
                    created_at,
                    post_title,
                    snapshot: serde_json::from_str(&snapshot_json).unwrap_or(Value::Null),
                    favorited_at,
                },
            )
            .collect();

        Ok((items, total))
    }

    pub async fn upsert_comment(
        &self,
        input: FavoriteCommentInput,
    ) -> anyhow::Result<FavoriteCommentItem> {
        let favorited_at = Utc::now().timestamp_millis();
        let snapshot_json = serde_json::to_string(&input.snapshot)?;

        sqlx::query(
            "INSERT INTO favorite_comments (comment_key, post_id, comment_id, kind, parent_floor_id, author, \
             content, image_url, reply_to_name, is_owner, like_count, created_at, post_title, snapshot_json, favorited_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(comment_key) DO UPDATE SET \
             author = excluded.author, content = excluded.content, image_url = excluded.image_url, \
             reply_to_name = excluded.reply_to_name, is_owner = excluded.is_owner, like_count = excluded.like_count, \
             created_at = excluded.created_at, post_title = excluded.post_title, \
             snapshot_json = excluded.snapshot_json, favorited_at = excluded.favorited_at",
        )
        .bind(&input.comment_key)
        .bind(input.post_id)
        .bind(input.comment_id)
        .bind(&input.kind)
        .bind(input.parent_floor_id)
        .bind(&input.author)
        .bind(&input.content)
        .bind(&input.image_url)
        .bind(&input.reply_to_name)
        .bind(if input.is_owner { 1_i64 } else { 0_i64 })
        .bind(input.like_count)
        .bind(&input.created_at)
        .bind(&input.post_title)
        .bind(&snapshot_json)
        .bind(favorited_at)
        .execute(&self.db)
        .await?;

        Ok(FavoriteCommentItem {
            comment_key: input.comment_key,
            post_id: input.post_id,
            comment_id: input.comment_id,
            kind: input.kind,
            parent_floor_id: input.parent_floor_id,
            author: input.author,
            content: input.content,
            image_url: input.image_url,
            reply_to_name: input.reply_to_name,
            is_owner: input.is_owner,
            like_count: input.like_count,
            created_at: input.created_at,
            post_title: input.post_title,
            snapshot: input.snapshot,
            favorited_at,
        })
    }

    pub async fn remove_comment(&self, comment_key: &str) -> anyhow::Result<()> {
        sqlx::query("DELETE FROM favorite_comments WHERE comment_key = ?")
            .bind(comment_key)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    pub async fn clear_comments(&self) -> anyhow::Result<()> {
        sqlx::query("DELETE FROM favorite_comments")
            .execute(&self.db)
            .await?;
        Ok(())
    }

    pub async fn all_comment_snapshots(&self) -> anyhow::Result<Vec<(String, String, Value)>> {
        let rows = sqlx::query_as::<_, (String, String, String)>(
            "SELECT comment_key, image_url, snapshot_json FROM favorite_comments",
        )
        .fetch_all(&self.db)
        .await?;
        Ok(rows
            .into_iter()
            .map(|(k, img, raw)| (k, img, serde_json::from_str(&raw).unwrap_or(Value::Null)))
            .collect())
    }

    /// 将历史单独收藏的 `sub_floor` 合并进已收藏的对应顶层评论快照中，
    /// 并把媒体引用迁移到父评论，避免重复卡片与图片丢失。
    pub async fn consolidate_legacy_sub_floors(
        &self,
        favorite_media: &crate::service::favorite_media::FavoriteMediaService,
    ) -> anyhow::Result<usize> {
        let sub_rows = sqlx::query_as::<_, (String, i64, i64, String)>(
            "SELECT comment_key, comment_id, parent_floor_id, snapshot_json \
             FROM favorite_comments WHERE kind = 'sub_floor' AND parent_floor_id > 0 \
             ORDER BY created_at ASC, favorited_at ASC",
        )
        .fetch_all(&self.db)
        .await?;

        let mut merged_count = 0usize;
        for (sub_key, sub_id, parent_floor_id, sub_snap_raw) in sub_rows {
            let parent_key = format!("floor-{}", parent_floor_id);
            let parent_snap_raw = sqlx::query_scalar::<_, String>(
                "SELECT snapshot_json FROM favorite_comments WHERE comment_key = ?",
            )
            .bind(&parent_key)
            .fetch_optional(&self.db)
            .await?;

            let Some(parent_snap_raw) = parent_snap_raw else {
                continue;
            };

            let mut parent_snap: Value =
                serde_json::from_str(&parent_snap_raw).unwrap_or_else(|_| serde_json::json!({}));
            let sub_snap: Value =
                serde_json::from_str(&sub_snap_raw).unwrap_or_else(|_| serde_json::json!({}));

            if let Some(obj) = parent_snap.as_object_mut() {
                let subs = obj
                    .entry("sub_floors")
                    .or_insert_with(|| Value::Array(Vec::new()));
                if !subs.is_array() {
                    *subs = Value::Array(Vec::new());
                }
                if let Some(arr) = subs.as_array_mut() {
                    let exists = arr.iter().any(|item| {
                        item.get("id").and_then(|v| v.as_i64()) == Some(sub_id) && sub_id > 0
                    });
                    if !exists && sub_snap.is_object() {
                        arr.push(sub_snap);
                    }
                    let new_len = arr.len() as i64;
                    let old_cnt = obj
                        .get("sub_floor_cnt")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    obj.insert("sub_floor_cnt".to_string(), Value::from(old_cnt.max(new_len)));
                }
            }

            let updated_json = serde_json::to_string(&parent_snap)?;
            sqlx::query("UPDATE favorite_comments SET snapshot_json = ? WHERE comment_key = ?")
                .bind(&updated_json)
                .bind(&parent_key)
                .execute(&self.db)
                .await?;

            let from_owner = format!("comment:{}", sub_key);
            let to_owner = format!("comment:{}", parent_key);
            favorite_media.copy_owner_refs(&from_owner, &to_owner).await?;

            self.remove_comment(&sub_key).await?;
            let _ = favorite_media.release_owner(&from_owner).await;
            merged_count += 1;
        }

        Ok(merged_count)
    }

    /// 清理指定父楼下残留的历史 `sub_floor` 记录，媒体引用先迁移给父楼。
    pub async fn cleanup_legacy_sub_floors_for_parent(
        &self,
        parent_floor_id: i64,
        favorite_media: &crate::service::favorite_media::FavoriteMediaService,
    ) -> anyhow::Result<()> {
        if parent_floor_id <= 0 {
            return Ok(());
        }
        let sub_keys = sqlx::query_scalar::<_, String>(
            "SELECT comment_key FROM favorite_comments WHERE kind = 'sub_floor' AND parent_floor_id = ?",
        )
        .bind(parent_floor_id)
        .fetch_all(&self.db)
        .await?;

        let to_owner = format!("comment:floor-{}", parent_floor_id);
        for sub_key in sub_keys {
            let from_owner = format!("comment:{}", sub_key);
            let _ = favorite_media.copy_owner_refs(&from_owner, &to_owner).await;
            let _ = self.remove_comment(&sub_key).await;
            let _ = favorite_media.release_owner(&from_owner).await;
        }
        Ok(())
    }
}
