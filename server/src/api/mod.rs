use crate::state::AppState;
use axum::{
    routing::{delete, get, post},
    Router,
};

pub mod auth;
pub mod favorites;
pub mod forum;
pub mod history;
pub mod media;
pub mod settings;

pub fn routes() -> Router<AppState> {
    Router::new()
        // 可选访问门禁
        .route("/auth/config", get(auth::config))
        .route("/auth/login", post(auth::login))
        // 青年湖底只读接口（无发帖、无评论、无点赞、无删帖）
        .route("/forum/meta", get(forum::get_meta))
        .route("/forum/posts", get(forum::list_posts))
        .route("/forum/posts/:id", get(forum::get_post_detail))
        .route("/forum/posts/:id/floors", get(forum::get_floors))
        .route(
            "/forum/posts/:id/official-replies",
            get(forum::get_official_replies),
        )
        .route("/forum/floors/:id/replies", get(forum::get_floor_replies))
        .route("/forum/tags/search", get(forum::search_tags))
        // 服务端图片代理与缓存
        .route("/media/qnhd/:kind/*path", get(media::get_qnhd_media))
        // 本地 SQLite 收藏系统（主贴 + 手动精选评论）
        .route(
            "/favorites",
            get(favorites::list)
                .put(favorites::upsert)
                .delete(favorites::clear),
        )
        .route("/favorites/keys", get(favorites::keys))
        .route("/favorites/import-official", post(favorites::import_official))
        .route(
            "/favorites/comments",
            get(favorites::list_comments)
                .put(favorites::upsert_comment)
                .delete(favorites::clear_comments),
        )
        .route("/favorites/comments/keys", get(favorites::comment_keys))
        .route(
            "/favorites/comments/:key",
            delete(favorites::remove_comment),
        )
        .route(
            "/favorites/:source/:id",
            get(favorites::get_one).delete(favorites::remove),
        )
        // 本地 SQLite 浏览历史
        .route(
            "/history",
            get(history::list)
                .put(history::upsert)
                .delete(history::clear),
        )
        .route("/history/remove", post(history::remove_many))
        // 设置、账号托管、每日自动签到与缓存管理
        .route(
            "/settings/account",
            get(settings::get_account)
                .put(settings::update_account)
                .delete(settings::clear_account),
        )
        .route("/settings/account/sign-in", post(settings::trigger_sign_in))
        .route("/settings/account/refresh", post(settings::refresh_profile))
        .route("/settings/system", get(settings::get_system_info))
        .route("/settings/cache", delete(settings::clear_cache))
}
