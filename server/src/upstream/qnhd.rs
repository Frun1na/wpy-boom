use reqwest::{multipart, Client};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum QnhdError {
    #[error("认证已失效，请重新登录")]
    Unauthorized,
    #[error("上游接口错误: {0}")]
    Api(String),
    #[error("网络请求失败: {0}")]
    Network(#[from] reqwest::Error),
}

pub type QnhdResult<T> = Result<T, QnhdError>;

#[derive(Clone)]
pub struct QnhdClient {
    http: Client,
    base_url: String,
    pic_base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostQuery {
    pub r#type: i64,
    pub page: u32,
    pub page_size: u32,
    pub search_mode: i64,
    pub etag: String,
    pub content: String,
    pub tag_id: String,
    pub department_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FloorQuery {
    pub post_id: i64,
    pub page: u32,
    pub page_size: u32,
    pub order: i64,
    pub only_owner: i64,
}

impl QnhdClient {
    pub fn new(base_url: String, pic_base_url: String) -> anyhow::Result<Self> {
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .connect_timeout(Duration::from_secs(8))
            .user_agent("WePeiYang-Web/1.0")
            .build()?;

        Ok(Self {
            http,
            base_url: ensure_trailing_slash(base_url),
            pic_base_url: ensure_trailing_slash(pic_base_url),
        })
    }

    pub fn pic_base_url(&self) -> &str {
        &self.pic_base_url
    }

    pub async fn login_by_password(&self, user: &str, password: &str) -> QnhdResult<String> {
        let url = format!("{}auth/passwd", self.base_url);
        let resp = self
            .http
            .get(&url)
            .query(&[("user", user), ("password", password)])
            .send()
            .await?;

        let data = parse_qnhd_response(resp).await?;
        let token = data
            .get("token")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| QnhdError::Api("登录响应未包含 token".to_string()))?;
        Ok(token.to_string())
    }

    pub async fn get_user_info(&self, token: &str) -> QnhdResult<Value> {
        self.get_json(token, "user", &[]).await
    }

    pub async fn get_post_types(&self, token: &str) -> QnhdResult<Value> {
        self.get_json(token, "posttypes", &[]).await
    }

    pub async fn get_departments(&self, token: &str) -> QnhdResult<Value> {
        self.get_json(token, "departments", &[]).await
    }

    pub async fn get_hot_tags(&self, token: &str) -> QnhdResult<Value> {
        self.get_json(token, "tags/hot", &[]).await
    }

    pub async fn get_rec_tag(&self, token: &str) -> QnhdResult<Value> {
        self.get_json(token, "tag/recommend", &[]).await
    }

    pub async fn search_tags(&self, token: &str, name: &str) -> QnhdResult<Value> {
        self.get_json(token, "tags", &[("name", name.to_string())])
            .await
    }

    pub async fn get_posts(&self, token: &str, q: &PostQuery) -> QnhdResult<Value> {
        let params = vec![
            ("type", q.r#type.to_string()),
            ("search_mode", q.search_mode.to_string()),
            ("etag", q.etag.clone()),
            ("content", q.content.clone()),
            ("tag_id", q.tag_id.clone()),
            ("department_id", q.department_id.clone()),
            ("page_size", q.page_size.to_string()),
            ("page", q.page.to_string()),
        ];
        self.get_json(token, "posts", &params).await
    }

    pub async fn get_post_by_id(&self, token: &str, id: i64) -> QnhdResult<Value> {
        self.get_json(token, "post", &[("id", id.to_string())]).await
    }

    pub async fn get_floors(&self, token: &str, q: &FloorQuery) -> QnhdResult<Value> {
        let params = vec![
            ("post_id", q.post_id.to_string()),
            ("page", q.page.to_string()),
            ("page_size", q.page_size.to_string()),
            ("order", q.order.to_string()),
            ("only_owner", q.only_owner.to_string()),
        ];
        self.get_json(token, "floors", &params).await
    }

    pub async fn get_floor_replies(
        &self,
        token: &str,
        floor_id: i64,
        page: u32,
        page_size: u32,
    ) -> QnhdResult<Value> {
        let params = vec![
            ("floor_id", floor_id.to_string()),
            ("page", page.to_string()),
            ("page_size", page_size.to_string()),
            ("pageBase", "0".to_string()),
        ];
        self.get_json(token, "floor/replys", &params).await
    }

    pub async fn get_official_replies(&self, token: &str, post_id: i64) -> QnhdResult<Value> {
        self.get_json(token, "post/replys", &[("post_id", post_id.to_string())])
            .await
    }

    /// 只读拉取账号在官方已收藏的帖子，用于一键导入本地收藏夹
    pub async fn get_official_favorites(
        &self,
        token: &str,
        page: u32,
        page_size: u32,
    ) -> QnhdResult<Value> {
        let params = vec![
            ("page", page.to_string()),
            ("page_size", page_size.to_string()),
        ];
        self.get_json(token, "posts/fav", &params).await
    }

    /// 唯一用于每日签到的浏览上报接口（湖底每日首次浏览帖子 +3 经验，不产生公开内容）
    pub async fn visit_post(&self, token: &str, post_id: i64) -> QnhdResult<Value> {
        let url = format!("{}post/visit", self.base_url);
        let form = multipart::Form::new().text("post_id", post_id.to_string());
        let resp = self
            .http
            .post(&url)
            .header("token", token)
            .multipart(form)
            .send()
            .await?;
        parse_qnhd_response(resp).await
    }

    /// 代理下载湖底图床图片
    pub async fn fetch_image_bytes(
        &self,
        kind: &str,
        path: &str,
        token: Option<&str>,
    ) -> QnhdResult<(Vec<u8>, String)> {
        let trimmed = path.trim_start_matches('/');
        let url = match kind {
            "origin" => format!("{}download/origin/{}", self.pic_base_url, trimmed),
            "thumb" => format!("{}download/thumb/{}", self.pic_base_url, trimmed),
            "static" => format!("https://qnhd.twt.edu.cn/{}", trimmed),
            "raw" => format!("{}{}", self.pic_base_url, trimmed),
            _ => return Err(QnhdError::Api("无效图片类型".to_string())),
        };

        let mut req = self.http.get(&url);
        if let Some(t) = token {
            req = req.header("token", t);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            return Err(QnhdError::Api(format!(
                "图片获取失败 (HTTP {})",
                resp.status().as_u16()
            )));
        }
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/jpeg")
            .to_string();
        let bytes = resp.bytes().await?.to_vec();
        Ok((bytes, content_type))
    }

    async fn get_json(
        &self,
        token: &str,
        path: &str,
        params: &[(&str, String)],
    ) -> QnhdResult<Value> {
        let url = format!("{}{}", self.base_url, path);
        let resp = self
            .http
            .get(&url)
            .header("token", token)
            .query(params)
            .send()
            .await?;
        parse_qnhd_response(resp).await
    }
}

async fn parse_qnhd_response(resp: reqwest::Response) -> QnhdResult<Value> {
    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err(QnhdError::Unauthorized);
    }
    let body: Value = resp.json().await?;
    let code = body.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    if code == 401 {
        return Err(QnhdError::Unauthorized);
    }
    if code == 200 {
        if let Some(err) = body
            .get("data")
            .and_then(|d| d.get("error"))
            .and_then(|e| e.as_str())
            .filter(|s| !s.is_empty())
        {
            if err.contains("认证") || err.to_lowercase().contains("token") {
                return Err(QnhdError::Unauthorized);
            }
            return Err(QnhdError::Api(err.to_string()));
        }
        return Ok(body.get("data").cloned().unwrap_or(Value::Null));
    }
    let msg = body
        .get("data")
        .and_then(|d| d.get("error"))
        .and_then(|e| e.as_str())
        .or_else(|| body.get("msg").and_then(|m| m.as_str()))
        .unwrap_or("上游请求失败");
    if msg.contains("认证") || msg.to_lowercase().contains("token") {
        return Err(QnhdError::Unauthorized);
    }
    Err(QnhdError::Api(msg.to_string()))
}

fn ensure_trailing_slash(mut s: String) -> String {
    if !s.ends_with('/') {
        s.push('/');
    }
    s
}
