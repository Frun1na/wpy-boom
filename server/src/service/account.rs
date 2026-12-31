use crate::upstream::qnhd::{PostQuery, QnhdClient, QnhdError};
use aes::{
    cipher::{block_padding::Pkcs7, BlockDecryptMut, BlockEncryptMut, KeyInit},
    Aes256,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use chrono::{FixedOffset, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{sqlite::SqliteRow, Row, SqlitePool};
use std::sync::Arc;
use tokio::sync::{Mutex, RwLock};

const CREDENTIAL_CRYPTO_SEED: &str = "vby-lake-local-auto-login-v1";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LoginStatus {
    LoggedOut,
    LoggingIn,
    LoggedIn,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SignInStatus {
    Pending,
    SigningIn,
    SignedIn,
    Failed,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: i64,
    pub nickname: String,
    pub avatar: String,
    pub level: i64,
    pub level_name: String,
    pub level_point: i64,
    pub cur_level_point: i64,
    pub next_level_point: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountState {
    pub username: Option<String>,
    pub auto_login: bool,
    pub auto_sign_in: bool,
    pub login_status: LoginStatus,
    pub sign_in_status: SignInStatus,
    pub last_sign_in_date: Option<String>,
    pub last_sign_in_at: Option<i64>,
    pub last_sign_in_detail: Option<String>,
    pub user: Option<UserProfile>,
}

impl AccountState {
    fn empty() -> Self {
        Self {
            username: None,
            auto_login: true,
            auto_sign_in: true,
            login_status: LoginStatus::LoggedOut,
            sign_in_status: SignInStatus::Pending,
            last_sign_in_date: None,
            last_sign_in_at: None,
            last_sign_in_detail: None,
            user: None,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    pub username: String,
    pub password: Option<String>,
    pub auto_login: bool,
    pub auto_sign_in: bool,
}

#[derive(Clone)]
struct SavedCredentials {
    username: String,
    password: String,
    auto_login: bool,
    auto_sign_in: bool,
}

pub struct AccountService {
    db: SqlitePool,
    qnhd: QnhdClient,
    credentials: RwLock<Option<SavedCredentials>>,
    lake_token: RwLock<Option<String>>,
    state: RwLock<AccountState>,
    login_lock: Mutex<()>,
    sign_in_lock: Mutex<()>,
}

impl AccountService {
    pub async fn new(db: SqlitePool, qnhd: QnhdClient) -> anyhow::Result<Self> {
        let row = sqlx::query(
            "SELECT username, password_cipher, auto_login, auto_sign_in, lake_token, \
             user_info_json, last_sign_in_date, last_sign_in_at, last_sign_in_detail \
             FROM wpy_account WHERE id = 1",
        )
        .fetch_optional(&db)
        .await?;

        let (saved, lake_token, state) = if let Some(row) = row {
            let creds = decode_credentials(&row)?;
            let lake_tok: Option<String> = row.try_get("lake_token")?;
            let user_json: Option<String> = row.try_get("user_info_json")?;
            let user = user_json
                .as_deref()
                .and_then(|s| serde_json::from_str::<UserProfile>(s).ok());
            let last_date: Option<String> = row.try_get("last_sign_in_date")?;
            let last_at: Option<i64> = row.try_get("last_sign_in_at")?;
            let last_detail: Option<String> = row.try_get("last_sign_in_detail")?;

            let today = beijing_today();
            let sign_status = if last_date.as_deref() == Some(today.as_str()) {
                SignInStatus::SignedIn
            } else {
                SignInStatus::Pending
            };

            let login_status = if lake_tok.as_deref().is_some_and(|s| !s.is_empty()) {
                LoginStatus::LoggedIn
            } else if creds.auto_login {
                LoginStatus::LoggingIn
            } else {
                LoginStatus::LoggedOut
            };

            let st = AccountState {
                username: Some(creds.username.clone()),
                auto_login: creds.auto_login,
                auto_sign_in: creds.auto_sign_in,
                login_status,
                sign_in_status: sign_status,
                last_sign_in_date: last_date,
                last_sign_in_at: last_at,
                last_sign_in_detail: last_detail,
                user,
            };

            (Some(creds), lake_tok, st)
        } else {
            (None, None, AccountState::empty())
        };

        Ok(Self {
            db,
            qnhd,
            credentials: RwLock::new(saved),
            lake_token: RwLock::new(lake_token),
            state: RwLock::new(state),
            login_lock: Mutex::new(()),
            sign_in_lock: Mutex::new(()),
        })
    }

    pub async fn state(&self) -> AccountState {
        let mut st = self.state.read().await.clone();
        let today = beijing_today();
        if st.sign_in_status == SignInStatus::SignedIn
            && st.last_sign_in_date.as_deref() != Some(today.as_str())
        {
            st.sign_in_status = SignInStatus::Pending;
        }
        st
    }

    pub async fn current_lake_token(&self) -> Option<String> {
        self.lake_token.read().await.clone().filter(|s| !s.is_empty())
    }

    /// 启动后台自动登录与每日自动签到守护任务
    pub fn start_background_tasks(self: &Arc<Self>) {
        let svc = self.clone();
        tokio::spawn(async move {
            let saved = svc.credentials.read().await.clone();
            if let Some(creds) = saved {
                if creds.auto_login {
                    if svc.current_lake_token().await.is_some() {
                        if let Err(err) = svc.refresh_user_info().await {
                            tracing::info!(%err, "stored token invalid, attempting auto re-login");
                            if let Err(login_err) = svc.perform_login(creds).await {
                                tracing::warn!(%login_err, "startup auto-login failed");
                            }
                        } else if creds.auto_sign_in {
                            let _ = svc.sign_in_if_needed(false).await;
                        }
                    } else if let Err(err) = svc.perform_login(creds).await {
                        tracing::warn!(%err, "startup auto-login failed");
                    }
                }
            }

            let mut interval = tokio::time::interval(std::time::Duration::from_secs(30 * 60));
            interval.tick().await;
            loop {
                interval.tick().await;
                let auto_sign = svc.state.read().await.auto_sign_in;
                let logged_in = svc.state.read().await.login_status == LoginStatus::LoggedIn;
                if auto_sign && logged_in {
                    if let Err(err) = svc.sign_in_if_needed(false).await {
                        tracing::warn!(%err, "scheduled daily sign-in failed");
                    }
                }
            }
        });
    }

    pub async fn save_and_login(
        self: &Arc<Self>,
        input: AccountInput,
    ) -> Result<AccountState, String> {
        let username = input.username.trim().to_string();
        if username.is_empty() {
            return Err("请输入学号或用户名".to_string());
        }

        let password = match input.password.map(|p| p.trim().to_string()) {
            Some(p) if !p.is_empty() => p,
            _ => self
                .credentials
                .read()
                .await
                .as_ref()
                .filter(|c| c.username == username)
                .map(|c| c.password.clone())
                .ok_or_else(|| "请输入密码".to_string())?,
        };

        let creds = SavedCredentials {
            username,
            password,
            auto_login: input.auto_login,
            auto_sign_in: input.auto_sign_in,
        };

        self.perform_login(creds).await?;
        Ok(self.state().await)
    }

    pub async fn clear(&self) -> anyhow::Result<AccountState> {
        let _guard = self.login_lock.lock().await;
        sqlx::query("DELETE FROM wpy_account WHERE id = 1")
            .execute(&self.db)
            .await?;
        *self.credentials.write().await = None;
        *self.lake_token.write().await = None;
        *self.state.write().await = AccountState::empty();
        Ok(self.state().await)
    }

    pub async fn relogin_lake(&self) -> Result<String, String> {
        let creds = self
            .credentials
            .read()
            .await
            .clone()
            .ok_or_else(|| "未保存账号凭据，请重新登录".to_string())?;
        let _guard = self.login_lock.lock().await;
        let token = self
            .qnhd
            .login_by_password(&creds.username, &creds.password)
            .await
            .map_err(|e| e.to_string())?;
        *self.lake_token.write().await = Some(token.clone());
        let _ = sqlx::query(
            "UPDATE wpy_account SET lake_token = ?, updated_at = strftime('%s','now') WHERE id = 1",
        )
        .bind(&token)
        .execute(&self.db)
        .await;
        self.state.write().await.login_status = LoginStatus::LoggedIn;
        Ok(token)
    }

    pub async fn with_lake_token<F, Fut, T>(&self, f: F) -> Result<T, QnhdError>
    where
        F: Fn(String) -> Fut,
        Fut: std::future::Future<Output = Result<T, QnhdError>>,
    {
        let token = match self.current_lake_token().await {
            Some(t) => t,
            None => self
                .relogin_lake()
                .await
                .map_err(|_| QnhdError::Unauthorized)?,
        };

        match f(token).await {
            Ok(val) => Ok(val),
            Err(QnhdError::Unauthorized) => {
                let new_token = self
                    .relogin_lake()
                    .await
                    .map_err(|_| QnhdError::Unauthorized)?;
                f(new_token).await
            }
            Err(other) => Err(other),
        }
    }

    pub async fn refresh_user_info(&self) -> Result<UserProfile, QnhdError> {
        let data = self
            .with_lake_token(|tok| {
                let client = self.qnhd.clone();
                async move { client.get_user_info(&tok).await }
            })
            .await?;

        let profile = parse_user_profile(&data)
            .ok_or_else(|| QnhdError::Api("无法解析用户信息".to_string()))?;

        if let Ok(json_str) = serde_json::to_string(&profile) {
            let _ = sqlx::query(
                "UPDATE wpy_account SET user_info_json = ?, updated_at = strftime('%s','now') WHERE id = 1",
            )
            .bind(json_str)
            .execute(&self.db)
            .await;
        }
        self.state.write().await.user = Some(profile.clone());
        Ok(profile)
    }

    pub async fn sign_in_if_needed(&self, force: bool) -> Result<AccountState, String> {
        let _guard = self.sign_in_lock.lock().await;

        let today = beijing_today();
        if !force {
            let st = self.state.read().await;
            if st.last_sign_in_date.as_deref() == Some(today.as_str()) {
                return Ok(st.clone());
            }
        }

        if self.state.read().await.login_status != LoginStatus::LoggedIn
            && self.current_lake_token().await.is_none()
        {
            return Err("尚未登录微北洋账号，无法签到".to_string());
        }

        self.state.write().await.sign_in_status = SignInStatus::SigningIn;

        let before = self.refresh_user_info().await.ok();

        let posts_res = self
            .with_lake_token(|tok| {
                let client = self.qnhd.clone();
                async move {
                    client
                        .get_posts(
                            &tok,
                            &PostQuery {
                                r#type: 0,
                                page: 1,
                                page_size: 3,
                                search_mode: 0,
                                etag: String::new(),
                                content: String::new(),
                                tag_id: String::new(),
                                department_id: String::new(),
                            },
                        )
                        .await
                }
            })
            .await;

        let first_post_id = match posts_res {
            Ok(data) => data
                .get("list")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.first())
                .and_then(|p| p.get("id"))
                .and_then(|id| id.as_i64()),
            Err(err) => {
                self.state.write().await.sign_in_status = SignInStatus::Failed;
                return Err(format!("签到获取帖子列表失败: {}", err));
            }
        };

        let Some(post_id) = first_post_id else {
            self.state.write().await.sign_in_status = SignInStatus::Failed;
            return Err("未找到可用于触发浏览签到的帖子".to_string());
        };

        let visit_res = self
            .with_lake_token(|tok| {
                let client = self.qnhd.clone();
                async move { client.visit_post(&tok, post_id).await }
            })
            .await;

        if let Err(err) = visit_res {
            self.state.write().await.sign_in_status = SignInStatus::Failed;
            return Err(format!("每日浏览签到失败: {}", err));
        }

        let after = self.refresh_user_info().await.ok();
        let detail = match (&before, &after) {
            (Some(b), Some(a)) if a.level_point > b.level_point => {
                format!(
                    "已浏览 #MP{}，经验 +{}（当前 LV{} · {}/{}）",
                    post_id,
                    a.level_point - b.level_point,
                    a.level,
                    a.level_point,
                    a.next_level_point
                )
            }
            (_, Some(a)) => {
                format!(
                    "已完成今日活跃浏览 #MP{}（今日经验可能已领取 · 当前 LV{} · {}/{}）",
                    post_id, a.level, a.level_point, a.next_level_point
                )
            }
            _ => format!("已完成今日浏览打卡（#MP{}）", post_id),
        };

        let now_ms = Utc::now().timestamp_millis();
        let _ = sqlx::query(
            "UPDATE wpy_account SET last_sign_in_date = ?, last_sign_in_at = ?, last_sign_in_detail = ?, \
             updated_at = strftime('%s','now') WHERE id = 1",
        )
        .bind(&today)
        .bind(now_ms)
        .bind(&detail)
        .execute(&self.db)
        .await;

        {
            let mut st = self.state.write().await;
            st.sign_in_status = SignInStatus::SignedIn;
            st.last_sign_in_date = Some(today);
            st.last_sign_in_at = Some(now_ms);
            st.last_sign_in_detail = Some(detail);
            if let Some(a) = after {
                st.user = Some(a);
            }
        }

        Ok(self.state().await)
    }

    async fn perform_login(self: &Arc<Self>, creds: SavedCredentials) -> Result<(), String> {
        let _guard = self.login_lock.lock().await;
        self.state.write().await.login_status = LoginStatus::LoggingIn;

        let token = match self
            .qnhd
            .login_by_password(&creds.username, &creds.password)
            .await
        {
            Ok(tok) => tok,
            Err(err) => {
                self.state.write().await.login_status = LoginStatus::LoggedOut;
                return Err(err.to_string());
            }
        };

        let user_profile = self
            .qnhd
            .get_user_info(&token)
            .await
            .ok()
            .and_then(|v| parse_user_profile(&v));
        let user_json = user_profile
            .as_ref()
            .and_then(|p| serde_json::to_string(p).ok());

        let cipher = encrypt_password(&creds.password).map_err(|e| e.to_string())?;
        sqlx::query(
            "INSERT INTO wpy_account (id, username, password_cipher, auto_login, auto_sign_in, lake_token, user_info_json, updated_at) \
             VALUES (1, ?, ?, ?, ?, ?, ?, strftime('%s','now')) \
             ON CONFLICT(id) DO UPDATE SET \
             username = excluded.username, \
             password_cipher = excluded.password_cipher, \
             auto_login = excluded.auto_login, \
             auto_sign_in = excluded.auto_sign_in, \
             lake_token = excluded.lake_token, \
             user_info_json = COALESCE(excluded.user_info_json, wpy_account.user_info_json), \
             updated_at = excluded.updated_at",
        )
        .bind(&creds.username)
        .bind(&cipher)
        .bind(creds.auto_login)
        .bind(creds.auto_sign_in)
        .bind(&token)
        .bind(&user_json)
        .execute(&self.db)
        .await
        .map_err(|e| format!("保存账号失败: {}", e))?;

        *self.credentials.write().await = Some(creds.clone());
        *self.lake_token.write().await = Some(token);

        let auto_sign_in = creds.auto_sign_in;
        {
            let mut st = self.state.write().await;
            st.username = Some(creds.username);
            st.auto_login = creds.auto_login;
            st.auto_sign_in = creds.auto_sign_in;
            st.login_status = LoginStatus::LoggedIn;
            if user_profile.is_some() {
                st.user = user_profile;
            }
        }

        if auto_sign_in {
            let svc = self.clone();
            tokio::spawn(async move {
                if let Err(err) = svc.sign_in_if_needed(false).await {
                    tracing::warn!(%err, "post-login auto sign-in failed");
                }
            });
        }

        Ok(())
    }
}

fn beijing_today() -> String {
    let cst = FixedOffset::east_opt(8 * 3600).expect("valid UTC+8 offset");
    Utc::now().with_timezone(&cst).format("%Y-%m-%d").to_string()
}

fn parse_user_profile(data: &Value) -> Option<UserProfile> {
    let user = data.get("user").unwrap_or(data);
    let id = user
        .get("id")
        .or_else(|| user.get("uid"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let nickname = user
        .get("nickname")
        .and_then(|v| v.as_str())
        .unwrap_or("用户")
        .to_string();
    let avatar = user
        .get("avatar")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let level_info = user.get("level_info");
    let level = level_info
        .and_then(|l| l.get("level"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let level_name = level_info
        .and_then(|l| l.get("level_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let cur_level_point = level_info
        .and_then(|l| l.get("cur_level_point"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let next_level_point = level_info
        .and_then(|l| l.get("next_level_point"))
        .and_then(|v| v.as_i64())
        .unwrap_or(100);
    let level_point = user
        .get("level_point")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);

    Some(UserProfile {
        id,
        nickname,
        avatar,
        level,
        level_name,
        level_point,
        cur_level_point,
        next_level_point,
    })
}

fn decode_credentials(row: &SqliteRow) -> anyhow::Result<SavedCredentials> {
    let password_cipher: String = row.try_get("password_cipher")?;
    Ok(SavedCredentials {
        username: row.try_get("username")?,
        password: decrypt_password(&password_cipher)?,
        auto_login: row.try_get::<i64, _>("auto_login")? != 0,
        auto_sign_in: row.try_get::<i64, _>("auto_sign_in")? != 0,
    })
}

fn credential_key() -> String {
    format!("{:x}", md5::compute(CREDENTIAL_CRYPTO_SEED))
}

fn encrypt_password(password: &str) -> anyhow::Result<String> {
    let key = credential_key();
    let encrypted = ecb::Encryptor::<Aes256>::new_from_slice(key.as_bytes())
        .map_err(|e| anyhow::anyhow!(e.to_string()))?
        .encrypt_padded_vec_mut::<Pkcs7>(password.as_bytes());
    Ok(BASE64.encode(encrypted))
}

fn decrypt_password(cipher_b64: &str) -> anyhow::Result<String> {
    let key = credential_key();
    let raw = BASE64.decode(cipher_b64)?;
    let decrypted = ecb::Decryptor::<Aes256>::new_from_slice(key.as_bytes())
        .map_err(|e| anyhow::anyhow!(e.to_string()))?
        .decrypt_padded_vec_mut::<Pkcs7>(&raw)
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;
    Ok(String::from_utf8(decrypted)?)
}
