CREATE TABLE IF NOT EXISTS favorite_comments (
    comment_key TEXT PRIMARY KEY,
    post_id INTEGER NOT NULL,
    comment_id INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'floor',
    parent_floor_id INTEGER NOT NULL DEFAULT 0,
    author TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    reply_to_name TEXT NOT NULL DEFAULT '',
    is_owner INTEGER NOT NULL DEFAULT 0,
    like_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT '',
    post_title TEXT NOT NULL DEFAULT '',
    snapshot_json TEXT NOT NULL DEFAULT '{}',
    favorited_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_favorite_comments_post
    ON favorite_comments(post_id, favorited_at DESC);

CREATE INDEX IF NOT EXISTS idx_favorite_comments_time
    ON favorite_comments(favorited_at DESC);

CREATE TABLE IF NOT EXISTS favorite_media (
    media_key TEXT PRIMARY KEY,
    file_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS favorite_media_refs (
    owner_key TEXT NOT NULL,
    media_key TEXT NOT NULL,
    PRIMARY KEY (owner_key, media_key)
);

CREATE INDEX IF NOT EXISTS idx_favorite_media_refs_media
    ON favorite_media_refs(media_key);
