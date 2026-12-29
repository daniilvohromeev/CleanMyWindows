// Online accounts are session-only. The main webview can request a provider,
// an operation and previously issued opaque IDs. No bearer material or remote
// endpoint is accepted from, or returned to, the webview.
mod auth;
pub fn project_link(path: &str) -> Result<()> {
    auth::browser(&format!(
        "https://github.com/daniilvohromeev/CleanMyWindows/{path}"
    ))
}
pub mod drive;
mod http;
pub mod mail;
use auth::{Access, ClientId};
use http::{Client, Network, Request};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    OneDrive,
    Google,
    Dropbox,
    Gmail,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Grant {
    Read,
    Body,
    Write,
}
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Error {
    Cancelled,
    Timeout,
    Setup,
    Listener,
    Unavailable,
    Network,
    Invalid,
    Auth,
    Expired,
    Changed,
    Forbidden,
    Quota,
    Limit,
    Account,
    Busy,
    Unconfirmed,
    Unsupported,
}
pub type Result<T> = std::result::Result<T, Error>;
pub(super) fn time() -> u64 {
    crate::now() / 1_000_000
}
fn digest(value: &str) -> String {
    Sha256::digest(value.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn number(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str()?.parse().ok())
}
fn text(v: &Value) -> Option<&str> {
    v.as_str()
        .filter(|s| !s.trim().is_empty() && s.len() < 8192 && !s.contains(['\r', '\n', '\0']))
}
fn required(v: &Value) -> Result<&str> {
    text(v).ok_or(Error::Invalid)
}
#[derive(Clone, Serialize, Debug)]
pub struct Profile {
    pub id: String,
    pub provider: Provider,
    pub label: String,
    pub total: Option<u64>,
    pub used: Option<u64>,
    pub checked: u64,
    pub expires: u64,
    pub expired: bool,
}
fn google(method: &'static str, segments: &[&str]) -> Result<Request> {
    Request::new(
        method,
        "www.googleapis.com",
        &[&["drive", "v3"][..], segments].concat(),
    )
}
fn graph(method: &'static str, segments: &[&str]) -> Result<Request> {
    Request::new(
        method,
        "graph.microsoft.com",
        &[&["v1.0", "me", "drive"][..], segments].concat(),
    )
}
fn gmail(method: &'static str, segments: &[&str]) -> Result<Request> {
    Request::new(
        method,
        "gmail.googleapis.com",
        &[&["gmail", "v1", "users", "me"][..], segments].concat(),
    )
}
fn identify(client: &Client<'_>, expires: u64) -> Result<Profile> {
    use Provider::*;
    let (key, label, total, used) = match client.provider {
        OneDrive => {
            let data = client.send(graph("GET", &[])?.query(&[("$select", "id,owner,quota")]))?;
            (
                required(&data["id"])?.to_owned(),
                text(&data["owner"]["user"]["displayName"])
                    .unwrap_or("OneDrive")
                    .to_owned(),
                number(&data["quota"]["total"]),
                number(&data["quota"]["used"]),
            )
        }
        Google => {
            let data = client.send(google("GET", &["about"])?.query(&[(
                "fields",
                "user(permissionId,displayName,emailAddress),storageQuota(limit,usage)",
            )]))?;
            let person = &data["user"];
            (
                required(&person["permissionId"])?.to_string(),
                text(&person["emailAddress"])
                    .or_else(|| text(&person["displayName"]))
                    .unwrap_or("Google Drive")
                    .to_owned(),
                number(&data["storageQuota"]["limit"]),
                number(&data["storageQuota"]["usage"]),
            )
        }
        Dropbox => {
            let data = client.dropbox(&["users", "get_current_account"], Value::Null)?;
            let space = match client.dropbox(&["users", "get_space_usage"], Value::Null) {
                Ok(s) => s,
                Err(Error::Forbidden) => Value::Null,
                Err(e) => return Err(e),
            };
            let allocation = &space["allocation"];
            let quota = if allocation[".tag"] == "individual" {
                number(&allocation["allocated"])
            } else {
                None
            };
            (
                required(&data["account_id"])?.to_owned(),
                text(&data["email"])
                    .or_else(|| text(&data["name"]["display_name"]))
                    .unwrap_or("Dropbox")
                    .to_owned(),
                quota,
                number(&space["used"]),
            )
        }
        Gmail => {
            let data = client.send(gmail("GET", &["profile"])?)?;
            let address = required(&data["emailAddress"])?.to_owned();
            (address.to_lowercase(), address, None, None)
        }
    };
    Ok(Profile {
        id: digest(&format!("{:?}/{key}", client.provider)),
        provider: client.provider,
        label,
        total,
        used,
        checked: time(),
        expires,
        expired: false,
    })
}
struct Session {
    profile: Profile,
    client: ClientId,
    access: Access,
    closed: AtomicBool,
    drive: Mutex<drive::Inventory>,
    inbox: Mutex<mail::Inbox>,
}
impl Session {
    fn check(&self) -> Result<()> {
        if self.closed.load(Ordering::Acquire) || time() >= self.access.expires {
            Err(Error::Expired)
        } else {
            Ok(())
        }
    }
    fn api<'a>(&'a self, transport: &'a dyn http::Transport) -> Result<Client<'a>> {
        self.check()?;
        Ok(Client {
            provider: self.profile.provider,
            token: &self.access.token,
            api: transport,
            stop: &self.closed,
        })
    }
    fn status(&self) -> Profile {
        Profile {
            expired: self.check().is_err(),
            ..self.profile.clone()
        }
    }
}
#[derive(Default)]
pub struct Registry {
    accounts: Mutex<BTreeMap<String, Arc<Session>>>,
    flow: Mutex<Option<Pending>>,
}
struct Pending {
    key: String,
    cancel: Arc<AtomicBool>,
    account: Option<String>,
}
struct Lease<'a> {
    registry: &'a Registry,
    stop: Arc<AtomicBool>,
}
impl Drop for Lease<'_> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.registry.flow.lock() {
            if guard
                .as_ref()
                .is_some_and(|p| Arc::ptr_eq(&p.cancel, &self.stop))
            {
                *guard = None
            }
        }
    }
}
impl Registry {
    fn begin(&self, job: &str, account: Option<&str>) -> Result<Lease<'_>> {
        if !(16..=128).contains(&job.len())
            || !job.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        {
            return Err(Error::Invalid);
        }
        let mut slot = self.flow.lock().map_err(|_| Error::Busy)?;
        if slot.is_some() {
            return Err(Error::Busy);
        }
        let stop = Arc::new(AtomicBool::new(false));
        *slot = Some(Pending {
            key: job.to_string(),
            cancel: stop.clone(),
            account: account.map(String::from),
        });
        Ok(Lease {
            registry: self,
            stop,
        })
    }
    pub fn cancel(&self, job: &str) {
        if let Ok(flow) = self.flow.lock() {
            if let Some(active) = flow.as_ref().filter(|f| f.key == job) {
                active.cancel.store(true, Ordering::Release)
            }
        }
    }
    fn get(&self, account: &str) -> Result<Arc<Session>> {
        let session = self
            .accounts
            .lock()
            .map_err(|_| Error::Busy)?
            .get(account)
            .cloned()
            .ok_or(Error::Account)?;
        session.check()?;
        Ok(session)
    }
    pub fn list(&self) -> Result<Vec<Profile>> {
        Ok(self
            .accounts
            .lock()
            .map_err(|_| Error::Busy)?
            .values()
            .map(|s| s.status())
            .collect())
    }
    pub fn connect(
        &self,
        job: &str,
        provider: Provider,
        id: &str,
        import: Option<std::fs::File>,
    ) -> Result<Profile> {
        let lease = self.begin(job, None)?;
        let client = ClientId::load(provider, id, import)?;
        let network = Network::start()?;
        let access = auth::authorize(provider, &client, Grant::Read, &network, &lease.stop)?;
        let api = Client {
            provider,
            token: &access.token,
            api: &network,
            stop: &lease.stop,
        };
        let profile = identify(&api, access.expires)?;
        let mut accounts = self.accounts.lock().map_err(|_| Error::Busy)?;
        if lease.stop.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        if accounts.len() >= 24 && !accounts.contains_key(&profile.id) {
            return Err(Error::Limit);
        }
        let entry = Session {
            profile: profile.clone(),
            client,
            access,
            closed: AtomicBool::new(false),
            drive: Mutex::default(),
            inbox: Mutex::default(),
        };
        if let Some(old) = accounts.insert(profile.id.clone(), Arc::new(entry)) {
            old.closed.store(true, Ordering::Release)
        }
        Ok(profile)
    }
    pub fn end_sessions(&self) {
        if let Ok(mut live) = self.accounts.lock() {
            for s in live.values() {
                s.closed.store(true, Ordering::Release)
            }
            live.clear()
        }
        if let Ok(p) = self.flow.lock() {
            if let Some(flow) = p.as_ref() {
                flow.cancel.store(true, Ordering::Release)
            }
        }
    }
    pub fn disconnect(&self, id: &str) -> Result<()> {
        let old = self
            .accounts
            .lock()
            .map_err(|_| Error::Busy)?
            .remove(id)
            .ok_or(Error::Account)?;
        old.closed.store(true, Ordering::Release);
        if let Ok(flow) = self.flow.lock() {
            if let Some(active) = flow.as_ref().filter(|f| f.account.as_deref() == Some(id)) {
                active.cancel.store(true, Ordering::Release)
            }
        }
        Ok(())
    }
    pub fn permissions(&self, provider: Provider) -> Result<()> {
        auth::browser(match provider {
            Provider::OneDrive => "https://account.live.com/consent/Manage",
            Provider::Gmail | Provider::Google => "https://myaccount.google.com/connections",
            Provider::Dropbox => "https://www.dropbox.com/account/connected_apps",
        })
    }
    // A separate short-lived grant is used only for the operation the user
    // reviewed. Verify the provider account again after browser account choice.
    fn consent(
        &self,
        session: &Session,
        grant: Grant,
        api: &dyn http::Transport,
        job: &str,
    ) -> Result<Access> {
        let lease = self.begin(job, Some(&session.profile.id))?;
        session.check()?;
        let provider = session.profile.provider;
        let access = auth::authorize(provider, &session.client, grant, api, &lease.stop)?;
        let client = Client {
            provider,
            token: &access.token,
            api,
            stop: &lease.stop,
        };
        let profile = identify(&client, access.expires)?;
        if profile.id != session.profile.id {
            return Err(Error::Account);
        }
        if lease.stop.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        session.check()?;
        Ok(access)
    }
}
