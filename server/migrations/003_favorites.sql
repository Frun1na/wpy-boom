CREATE TABLE IF NOT EXISTS favorites (
    item_key TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    post_id INTEGER NOT NULL,
    board_id INTEGER NOT NULL DEFAULT 0,
    board_name TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    author TEXT NOT NULL,
    tag_name TEXT NOT NULL DEFAULT '',
    cover_image TEXT NOT NULL DEFAULT '',
    images_json TEXT NOT NULL DEFAULT '[]',
    snapshot_json TEXT NOT NULL DEFAULT '{}',
    post_created_at TEXT NOT NULL DEFAULT '',
    favorited_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_favorites_favorited_at
    ON favorites(favorited_at DESC);

CREATE INDEX IF NOT EXISTS idx_favorites_source
    ON favorites(source, favorited_at DESC);
