CREATE TABLE IF NOT EXISTS reading_history (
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
    post_created_at TEXT NOT NULL DEFAULT '',
    last_read_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reading_history_last_read_at
    ON reading_history(last_read_at DESC);
