// Fixed provider endpoints only. No tokens, next links or response bodies
// are included in errors, logs, the operation history or IPC arguments.
use super::{Error, Provider, Result};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use url::Url;
use zeroize::Zeroizing;

pub(crate) enum Body {
    Empty,
    Json(Value),
    Form(Zeroizing<String>),
}
pub(crate) struct Request {
    pub method: &'static str,
    pub url: Url,
    pub body: Body,
    pub revision: Option<String>,
}
impl Request {
    pub fn new(method: &'static str, host: &str, path: &[&str]) -> Result<Self> {
        if path
            .iter()
            .any(|s| s.is_empty() || matches!(*s, "." | "..") || s.contains(['\r', '\n', '\0']))
        {
            return Err(Error::Invalid);
        }
        let mut url = Url::parse(&format!("https://{host}/")).map_err(|_| Error::Invalid)?;
        url.path_segments_mut()
            .map_err(|_| Error::Invalid)?
            .extend(path);
        Ok(Self {
            method,
            url,
            body: Body::Empty,
            revision: None,
        })
    }
    pub fn query(mut self, items: &[(&str, &str)]) -> Self {
        self.url
            .query_pairs_mut()
            .extend_pairs(items.iter().copied());
        self
    }
    pub fn json(mut self, payload: Value) -> Self {
        self.body = Body::Json(payload);
        self
    }
    pub fn form(mut self, fields: &[(&str, &str)]) -> Self {
        self.body = Body::Form(Zeroizing::new(
            url::form_urlencoded::Serializer::new(String::new())
                .extend_pairs(fields.iter().copied())
                .finish(),
        ));
        self
    }
    pub fn revision(mut self, value: &str) -> Result<Self> {
        if value.is_empty() || value.len() > 1024 || value.contains(['\r', '\n']) {
            return Err(Error::Invalid);
        }
        self.revision = Some(value.into());
        Ok(self)
    }
    pub fn permitted(&self, provider: Provider, authorized: bool) -> bool {
        let url = &self.url;
        if url.scheme() != "https"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || url.fragment().is_some()
        {
            return false;
        }
        let Some(host) = url.host_str() else {
            return false;
        };
        let path = url.path();
        use Provider::*;
        match (provider, host, authorized) {
            (OneDrive, "login.microsoftonline.com", false) => path == "/common/oauth2/v2.0/token",
            (OneDrive, "graph.microsoft.com", true) => {
                path == "/v1.0/me/drive" || path.starts_with("/v1.0/me/drive/")
            }
            (Google | Gmail, "oauth2.googleapis.com", false) => {
                matches!(path, "/token" | "/revoke")
            }
            (Google, "www.googleapis.com", true) => path.starts_with("/drive/v3/"),
            (Gmail, "gmail.googleapis.com", true) => path.starts_with("/gmail/v1/users/me/"),
            (Dropbox, "api.dropboxapi.com", false) => path == "/oauth2/token",
            (Dropbox, "api.dropboxapi.com", true) => matches!(
                path,
                "/2/users/get_current_account"
                    | "/2/users/get_space_usage"
                    | "/2/files/list_folder"
                    | "/2/files/list_folder/continue"
                    | "/2/files/get_metadata"
                    | "/2/files/delete_v2"
                    | "/2/auth/token/revoke"
            ),
            _ => false,
        }
    }
}
pub(crate) trait Transport: Send + Sync {
    fn send(&self, request: Request, token: Option<&str>) -> Result<Value>;
}
pub(crate) struct Client<'a> {
    pub provider: Provider,
    pub token: &'a str,
    pub api: &'a dyn Transport,
    pub stop: &'a AtomicBool,
}
impl Client<'_> {
    pub fn send(&self, r: Request) -> Result<Value> {
        if self.stop.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        if self.token.is_empty() || !r.permitted(self.provider, true) {
            return Err(Error::Invalid);
        }
        self.api.send(r, Some(self.token))
    }
    pub fn dropbox(&self, route: &[&str], body: Value) -> Result<Value> {
        self.send(
            Request::new("POST", "api.dropboxapi.com", &[&["2"][..], route].concat())?.json(body),
        )
    }
}
#[cfg(windows)]
pub(crate) struct Network(reqwest::blocking::Client);
#[cfg(windows)]
impl Network {
    pub fn start() -> Result<Self> {
        use std::time::Duration;
        reqwest::blocking::Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(22))
            .user_agent(concat!("CleanMyWindows/", env!("CARGO_PKG_VERSION")))
            .build()
            .map(Self)
            .map_err(|_| Error::Network)
    }
}
#[cfg(windows)]
impl Transport for Network {
    fn send(&self, r: Request, token: Option<&str>) -> Result<Value> {
        use std::io::Read;
        let method =
            reqwest::Method::from_bytes(r.method.as_bytes()).map_err(|_| Error::Invalid)?;
        let mut req = self
            .0
            .request(method, r.url)
            .header("Accept", "application/json");
        if let Some(t) = token {
            req = req.bearer_auth(t)
        }
        if let Some(rev) = r.revision {
            req = req.header("If-Match", rev)
        }
        req = match r.body {
            Body::Empty => req,
            Body::Json(j) => req
                .header("Content-Type", "application/json")
                .body(serde_json::to_vec(&j).map_err(|_| Error::Invalid)?),
            Body::Form(data) => req
                .header("Content-Type", "application/x-www-form-urlencoded")
                .body(data.as_bytes().to_vec()),
        };
        let reply = req.send().map_err(|_| Error::Network)?;
        let status = reply.status().as_u16();
        const MAX: u64 = 8 * 1024 * 1024;
        if reply.content_length().is_some_and(|n| n > MAX) {
            return Err(Error::Limit);
        }
        let mut data = Zeroizing::new(Vec::new());
        reply
            .take(MAX + 1)
            .read_to_end(&mut data)
            .map_err(|_| Error::Network)?;
        if data.len() as u64 > MAX {
            return Err(Error::Limit);
        }
        match status {
            200..=299 if data.is_empty() => Ok(Value::Null),
            200..=299 => serde_json::from_slice(&data).map_err(|_| Error::Invalid),
            400 if token.is_none() => Err(Error::Auth),
            401 => Err(Error::Expired),
            403 => Err(Error::Forbidden),
            404 | 409 | 412 => Err(Error::Changed),
            429 | 507 => Err(Error::Quota),
            _ => Err(Error::Network),
        }
    }
}
#[cfg(not(windows))]
pub(crate) struct Network;
#[cfg(not(windows))]
impl Network {
    pub fn start() -> Result<Self> {
        Err(Error::Unavailable)
    }
}
#[cfg(not(windows))]
impl Transport for Network {
    fn send(&self, r: Request, _: Option<&str>) -> Result<Value> {
        let _ = r.method;
        match r.body {
            Body::Empty => (),
            Body::Form(data) => drop(data),
            Body::Json(v) => drop(v),
        }
        Err(Error::Unavailable)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tokens_are_bound_to_the_provider() {
        let r = Request::new(
            "GET",
            "graph.microsoft.com",
            &["v1.0", "me", "drive", "items", "X/Y"],
        )
        .unwrap();
        assert!(r.permitted(Provider::OneDrive, true));
        assert!(r.url.path().ends_with("X%2FY"));
        assert!(!r.permitted(Provider::Dropbox, true));
        assert!(!r.permitted(Provider::OneDrive, false));
        assert!(Request::new("GET", "graph.microsoft.com", &[".."]).is_err());
        let mut r = r;
        for url in [
            "https://graph.microsoft.com.attacker.test/v1.0/me/drive",
            "http://graph.microsoft.com/v1.0/me/drive",
            "https://guest@graph.microsoft.com/v1.0/me/drive",
            "https://graph.microsoft.com/v1.0/users",
            "https://graph.microsoft.com:8080/v1.0/me/drive",
        ] {
            r.url = Url::parse(url).unwrap();
            assert!(!r.permitted(Provider::OneDrive, true))
        }
    }
}
