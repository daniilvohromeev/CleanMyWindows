use super::{
    http::{Request, Transport},
    Error, Grant, Provider, Result,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use url::Url;
use zeroize::Zeroizing;
pub(crate) struct ClientId {
    pub id: String,
    secret: Option<Zeroizing<String>>,
}
impl ClientId {
    pub fn checked(provider: Provider, id: &str) -> Result<Self> {
        let id = id.trim();
        let characters = id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c));
        let format = match provider {
            Provider::Google | Provider::Gmail => {
                id.ends_with(".apps.googleusercontent.com") && id.len() > 28
            }
            Provider::OneDrive => {
                id.len() == 36
                    && id.as_bytes().iter().enumerate().all(|(i, b)| {
                        if matches!(i, 8 | 13 | 18 | 23) {
                            *b == b'-'
                        } else {
                            b.is_ascii_hexdigit()
                        }
                    })
            }
            Provider::Dropbox => (8..=96).contains(&id.len()) && !id.contains('.'),
        };
        if !format || !characters || id.len() > 256 {
            return Err(Error::Setup);
        }
        Ok(Self {
            id: id.into(),
            secret: None,
        })
    }
    pub fn load(provider: Provider, id: &str, import: bool) -> Result<Self> {
        if !import {
            return Self::checked(provider, id);
        }
        if !matches!(provider, Provider::Google | Provider::Gmail) {
            return Err(Error::Setup);
        }
        #[cfg(windows)]
        {
            let path = rfd::FileDialog::new()
                .add_filter("Google OAuth Desktop", &["json"])
                .pick_file()
                .ok_or(Error::Cancelled)?;
            if !crate::protection::local_path(&path)
                || !crate::valid(&path)
                || !path
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("json"))
            {
                return Err(Error::Setup);
            }
            let mut data = Zeroizing::new(Vec::new());
            std::fs::File::open(path)
                .map_err(|_| Error::Setup)?
                .take(65537)
                .read_to_end(&mut data)
                .map_err(|_| Error::Setup)?;
            if data.len() > 65536 {
                return Err(Error::Setup);
            }
            Self::installed(provider, &data)
        }
        #[cfg(not(windows))]
        Err(Error::Unavailable)
    }
    #[cfg(any(windows, test))]
    fn installed(provider: Provider, bytes: &[u8]) -> Result<Self> {
        #[derive(serde::Deserialize)]
        struct GoogleApp {
            client_id: String,
            client_secret: Option<String>,
        }
        #[derive(serde::Deserialize)]
        struct Desktop {
            installed: GoogleApp,
        }
        // Endpoints and redirect addresses in imported files are intentionally ignored.
        let config = serde_json::from_slice::<Desktop>(bytes)
            .map_err(|_| Error::Setup)?
            .installed;
        let mut client = Self::checked(provider, &config.client_id)?;
        client.secret = config.client_secret.map(Zeroizing::new);
        if client
            .secret
            .as_ref()
            .is_some_and(|v| v.is_empty() || v.len() > 512 || v.contains(char::is_control))
        {
            return Err(Error::Setup);
        }
        Ok(client)
    }
}
pub(crate) fn nonce() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| Error::Unavailable)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}
pub(super) fn permissions(provider: Provider, grant: Grant) -> Result<&'static str> {
    use Grant::*;
    use Provider::*;
    Ok(match (provider, grant) {
        (OneDrive, Read) => "https://graph.microsoft.com/Files.Read",
        (OneDrive, Write) => "https://graph.microsoft.com/Files.ReadWrite",
        (Google, Read) => "https://www.googleapis.com/auth/drive.metadata.readonly",
        (Google, Write) => "https://www.googleapis.com/auth/drive",
        (Dropbox, Read) => "account_info.read files.metadata.read",
        (Dropbox, Write) => "account_info.read files.metadata.read files.content.write",
        (Gmail, Read) => "https://www.googleapis.com/auth/gmail.metadata",
        (Gmail, Body) => "https://www.googleapis.com/auth/gmail.readonly",
        (Gmail, Write) => "https://www.googleapis.com/auth/gmail.modify",
        _ => return Err(Error::Invalid),
    })
}
pub struct Access {
    pub(crate) token: Zeroizing<String>,
    pub expires: u64,
}
struct Flow<'a> {
    provider: Provider,
    client: &'a ClientId,
    grant: Grant,
    host: String,
    verifier: Zeroizing<String>,
    state: String,
}
impl<'a> Flow<'a> {
    fn create(provider: Provider, client: &'a ClientId, grant: Grant, port: u16) -> Result<Self> {
        let hostname = if matches!(provider, Provider::Dropbox | Provider::OneDrive) {
            "localhost"
        } else {
            "127.0.0.1"
        };
        Ok(Self {
            provider,
            grant,
            client,
            host: format!("{hostname}:{port}"),
            verifier: Zeroizing::new(nonce()?),
            state: nonce()?,
        })
    }
    fn redirect(&self) -> String {
        format!("http://{}/", self.host)
    }
    fn url(&self) -> Result<Url> {
        let url = match self.provider {
            Provider::OneDrive => "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            Provider::Google | Provider::Gmail => "https://accounts.google.com/o/oauth2/v2/auth",
            Provider::Dropbox => "https://www.dropbox.com/oauth2/authorize",
        };
        let mut target = Url::parse(url).map_err(|_| Error::Setup)?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(self.verifier.as_bytes()));
        {
            let mut params = target.query_pairs_mut();
            params
                .append_pair("client_id", &self.client.id)
                .append_pair("response_type", "code")
                .append_pair("redirect_uri", &self.redirect())
                .append_pair("state", &self.state)
                .append_pair("scope", permissions(self.provider, self.grant)?)
                .append_pair("code_challenge", &challenge)
                .append_pair("code_challenge_method", "S256");
            match self.provider {
                Provider::Dropbox => {
                    params
                        .append_pair("token_access_type", "online")
                        .append_pair("force_reapprove", "true")
                        .append_pair("force_reauthentication", "true");
                }
                Provider::OneDrive => {
                    params
                        .append_pair("prompt", "select_account")
                        .append_pair("response_mode", "query");
                }
                Provider::Google | Provider::Gmail => {
                    params
                        .append_pair("prompt", "select_account consent")
                        .append_pair("access_type", "online");
                }
            }
        }
        Ok(target)
    }
    fn parse(&self, request: &str) -> Result<String> {
        let mut lines = request.split("\r\n");
        let line = lines.next().ok_or(Error::Invalid)?;
        let path = line
            .strip_prefix("GET ")
            .and_then(|v| v.strip_suffix(" HTTP/1.1"))
            .ok_or(Error::Invalid)?;
        let query = path.strip_prefix("/?").ok_or(Error::Invalid)?;
        let mut hosts = lines
            .filter_map(|l| l.split_once(':'))
            .filter(|(k, _)| k.eq_ignore_ascii_case("Host"));
        if hosts.next().is_none_or(|(_, h)| h.trim() != self.host) || hosts.next().is_some() {
            return Err(Error::Invalid);
        }
        let mut params = std::collections::HashMap::new();
        for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
            if params.insert(key, value).is_some() {
                return Err(Error::Invalid);
            }
        }
        if params.get("state").is_none_or(|v| v != &self.state) {
            return Err(Error::Invalid);
        }
        if params.contains_key("error") {
            return Err(Error::Cancelled);
        }
        params
            .get("code")
            .filter(|s| !s.is_empty() && s.len() <= 8192 && !s.contains(char::is_control))
            .map(|v| v.to_string())
            .ok_or(Error::Invalid)
    }
    fn exchange(&self, api: &dyn Transport, code: &str) -> Result<Access> {
        let (host, path): (&str, &[&str]) = match self.provider {
            Provider::Google | Provider::Gmail => ("oauth2.googleapis.com", &["token"]),
            Provider::Dropbox => ("api.dropboxapi.com", &["oauth2", "token"]),
            Provider::OneDrive => (
                "login.microsoftonline.com",
                &["common", "oauth2", "v2.0", "token"],
            ),
        };
        let redirect = self.redirect();
        let mut fields = vec![
            ("client_id", self.client.id.as_str()),
            ("redirect_uri", &redirect),
            ("grant_type", "authorization_code"),
            ("code", code),
            ("code_verifier", self.verifier.as_str()),
        ];
        if let Some(secret) = &self.client.secret {
            fields.push(("client_secret", secret.as_str()))
        }
        let req = Request::new("POST", host, path)?.form(&fields);
        if !req.permitted(self.provider, false) {
            return Err(Error::Invalid);
        }
        let mut response = api.send(req, None)?;
        let token = match response["access_token"].take() {
            serde_json::Value::String(v)
                if !v.is_empty() && v.len() <= 32768 && !v.contains(char::is_control) =>
            {
                Zeroizing::new(v)
            }
            _ => return Err(Error::Auth),
        };
        if response["token_type"]
            .as_str()
            .is_none_or(|s| !s.eq_ignore_ascii_case("Bearer"))
        {
            return Err(Error::Auth);
        }
        let seconds = response["expires_in"]
            .as_u64()
            .unwrap_or(1800)
            .min(86400)
            .saturating_sub(30);
        if seconds == 0 {
            return Err(Error::Expired);
        }
        Ok(Access {
            token,
            expires: super::time() + seconds * 1000,
        })
    }
}
#[cfg(windows)]
pub(super) fn browser(url: &str) -> Result<()> {
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let address: Vec<u16> = url.encode_utf16().chain(Some(0)).collect();
    let command = windows_sys::core::w!("open");
    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            command,
            address.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if rc as usize > 32 {
        Ok(())
    } else {
        Err(Error::Unavailable)
    }
}
#[cfg(not(windows))]
pub(super) fn browser(_: &str) -> Result<()> {
    Err(Error::Unavailable)
}
pub fn authorize(
    provider: Provider,
    client: &ClientId,
    grant: Grant,
    api: &dyn Transport,
    stop: &AtomicBool,
) -> Result<Access> {
    let port = if provider == Provider::Dropbox {
        53683
    } else {
        0
    };
    let listener =
        TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).map_err(|_| Error::Listener)?;
    listener
        .set_nonblocking(true)
        .map_err(|_| Error::Listener)?;
    let flow = Flow::create(
        provider,
        client,
        grant,
        listener.local_addr().map_err(|_| Error::Listener)?.port(),
    )?;
    if stop.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    browser(flow.url()?.as_str())?;
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(180) {
        if stop.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        let (mut stream, peer) = match listener.accept() {
            Ok(s) => s,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(75));
                continue;
            }
            Err(_) => return Err(Error::Listener),
        };
        if !peer.ip().is_loopback() {
            continue;
        }
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
        let mut buf = Zeroizing::new(Vec::new());
        let mut b = [0u8; 2048];
        while buf.len() < 16384
            && !buf.windows(4).any(|p| p == b"\r\n\r\n")
            && started.elapsed() < Duration::from_secs(180)
            && !stop.load(Ordering::Acquire)
        {
            let Ok(n) = stream.read(&mut b) else { break };
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&b[..n]);
        }
        let response = if buf.len() <= 16384 && buf.ends_with(b"\r\n\r\n") {
            std::str::from_utf8(&buf).ok().map(|s| flow.parse(s))
        } else {
            None
        };
        let recognized = matches!(response, Some(Ok(_) | Err(Error::Cancelled)));
        let status = if recognized {
            "200 OK"
        } else {
            "400 Bad Request"
        };
        let msg = if recognized {
            "CleanMyWindows\nМожно вернуться в приложение и закрыть эту вкладку.\nReturn to the app and close this tab."
        } else {
            "Invalid response."
        };
        let _=write!(stream,"HTTP/1.1 {status}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'\r\nContent-Length: {}\r\n\r\n{msg}",msg.len());
        drop(stream);
        if !recognized {
            continue;
        }
        if stop.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        let code = Zeroizing::new(response.ok_or(Error::Invalid)??);
        return flow.exchange(api, &code);
    }
    Err(Error::Timeout)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_flow_accepts_only_the_expected_response() {
        let app = ClientId::checked(
            Provider::Google,
            "123456789-test.apps.googleusercontent.com",
        )
        .unwrap();
        let flow = Flow::create(Provider::Google, &app, Grant::Read, 19092).unwrap();
        let valid = format!(
            "GET /?code=example&state={} HTTP/1.1\r\nHost: 127.0.0.1:19092\r\n\r\n",
            flow.state
        );
        assert_eq!(flow.parse(&valid).unwrap(), "example");
        for bad in [
            valid.replace(&flow.state, "invalid"),
            valid.replace("127.0.0.1", "example.test"),
            valid.replace("/?", "//?"),
            valid.replace("code=example", "code=example&code=twice"),
        ] {
            assert_eq!(flow.parse(&bad), Err(Error::Invalid))
        }
        assert_eq!(
            flow.parse(&valid.replace("code=example", "error=access_denied")),
            Err(Error::Cancelled)
        );
        let url = flow.url().unwrap();
        assert!(url.as_str().contains("S256"));
        assert!(!url.as_str().contains(flow.verifier.as_str()));
        assert!(url.as_str().contains("drive.metadata.readonly"));
        assert!(ClientId::installed(Provider::Google, br#"{"web":{"client_id":"web"}}"#).is_err());
        assert!(ClientId::checked(Provider::Dropbox, "https://wrong.test/").is_err());
        assert!(permissions(Provider::Dropbox, Grant::Body).is_err());
    }
}
