CREATE TABLE IF NOT EXISTS wpy_account (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    password_cipher TEXT NOT NULL,
    auto_login INTEGER NOT NULL DEFAULT 1,
    auto_sign_in INTEGER NOT NULL DEFAULT 1,
    lake_token TEXT,
    laf_token TEXT,
    user_info_json TEXT,
    last_sign_in_date TEXT,
    last_sign_in_at INTEGER,
    last_sign_in_detail TEXT,
    updated_at INTEGER NOT NULL
);
