use sha2::{Digest, Sha256};
use std::sync::Arc;

const SESSION_SALT: &str = "vby-lake-access-gate-v1";

#[derive(Clone)]
pub struct AccessGateService {
    password: Option<Arc<str>>,
    expected_token: Option<Arc<str>>,
}

impl AccessGateService {
    pub fn new(password: Option<String>) -> Self {
        let password = password
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty());
        let expected_token = password.as_deref().map(compute_token).map(Arc::<str>::from);
        let password = password.map(Arc::<str>::from);
        tracing::info!(enabled = password.is_some(), "访问门禁初始化完成");
        Self {
            password,
            expected_token,
        }
    }

    pub fn enabled(&self) -> bool {
        self.password.is_some()
    }

    pub fn verify_password(&self, candidate: &str) -> bool {
        self.password
            .as_deref()
            .is_none_or(|expected| constant_time_equals(expected.as_bytes(), candidate.as_bytes()))
    }

    pub fn verify_token(&self, token: Option<&str>) -> bool {
        let Some(expected) = self.expected_token.as_deref() else {
            return true;
        };
        let Some(actual) = token else {
            return false;
        };
        constant_time_equals(expected.as_bytes(), actual.as_bytes())
    }

    pub fn session_token(&self) -> Option<&str> {
        self.expected_token.as_deref()
    }
}

fn compute_token(password: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(SESSION_SALT.as_bytes());
    hasher.update(b":");
    hasher.update(password.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn constant_time_equals(expected: &[u8], actual: &[u8]) -> bool {
    let mut diff = expected.len() ^ actual.len();
    let max_len = expected.len().max(actual.len());
    for i in 0..max_len {
        let a = expected.get(i).copied().unwrap_or_default();
        let b = actual.get(i).copied().unwrap_or_default();
        diff |= usize::from(a ^ b);
    }
    diff == 0
}
