// Chrome and Edge Native Messaging. The allowlist has a single fixed origin.
// The companion reports counts, never URLs, titles, queries, forms or cookies.
// The one optional file receipt is bound to the local user's Downloads folder.
use crate::{
    now,
    protection::{local_path, Rules},
    stamp, valid,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    path::{Path, PathBuf},
};
pub const ORIGIN: &str = "chrome-extension://nmojlplildckhjfeihkkfbjamfchgaag/";
pub const HOST: &str = "app.cleanmywindows.browser";
const ERROR: &str = "Не удалось настроить связь с браузером";
const INVALID: &str = "Связь с расширением не подтверждена";
const VERSION: u32 = 1;
const ASSETS: [(&str, &str); 6] = [
    (
        "manifest.json",
        include_str!("../../browser-care/manifest.json"),
    ),
    ("worker.js", include_str!("../../browser-care/worker.js")),
    ("policy.js", include_str!("../../browser-care/policy.js")),
    ("panel.js", include_str!("../../browser-care/panel.js")),
    ("panel.css", include_str!("../../browser-care/panel.css")),
    ("panel.html", include_str!("../../browser-care/panel.html")),
];
fn base() -> Result<PathBuf, String> {
    Ok(Rules::config()?.with_file_name("BrowserCare"))
}
fn read<T: for<'a> Deserialize<'a>>(path: &Path) -> Option<T> {
    if !valid(path)
        || !fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.len() < 2 * 1024 * 1024)
    {
        return None;
    }
    let mut buffer = vec![];
    File::open(path)
        .ok()?
        .take(2 * 1024 * 1024)
        .read_to_end(&mut buffer)
        .ok()?;
    serde_json::from_slice(&buffer).ok()
}
fn write(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or(ERROR)?;
    if !valid(parent) || data.len() >= 2 * 1024 * 1024 {
        return Err(ERROR.into());
    }
    let tmp = parent.join(format!("write-{}.tmp", now()));
    let mut file = File::create_new(&tmp).map_err(|_| ERROR)?;
    let result = file
        .write_all(data)
        .and_then(|_| file.sync_all())
        .and_then(|_| {
            drop(file);
            fs::rename(&tmp, path)
        });
    if result.is_err() {
        let _ = fs::remove_file(tmp);
        return Err(ERROR.into());
    }
    Ok(())
}
fn store<T: Serialize>(path: &Path, data: &T) -> Result<(), String> {
    write(path, &serde_json::to_vec(data).map_err(|_| ERROR)?)
}
fn hex(input: &[u8]) -> String {
    input.iter().map(|b| format!("{b:02x}")).collect()
}
fn fingerprint(data: &str) -> String {
    hex(&Sha256::digest(data.as_bytes()))
}
fn time() -> u64 {
    now() / 1_000_000
}
#[derive(Default, Serialize, Deserialize)]
struct Pair {
    key: String,
    browser: String,
    valid_until: u64,
    code: String,
}
#[derive(Default, Serialize, Deserialize)]
pub struct Status {
    installed: bool,
    paired: bool,
    browser: String,
    code: Option<String>,
    timestamp: u64,
    open: u32,
    paused: u32,
    duplicates: u32,
    receipts: usize,
    path: PathBuf,
}
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Messenger {
    Telegram,
    Whatsapp,
    Discord,
}
impl Messenger {
    fn label(self) -> &'static str {
        match self {
            Self::Telegram => "Telegram Web",
            Self::Whatsapp => "WhatsApp Web",
            Self::Discord => "Discord Web",
        }
    }
}
#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields, default)]
struct Message {
    protocol: u32,
    action: String,
    browser: String,
    code: String,
    pair: String,
    open: u32,
    paused: u32,
    duplicates: u32,
    filename: PathBuf,
    bytes: u64,
    messenger: Option<Messenger>,
}
#[derive(Default)]
pub struct Bridge {
    lease: Option<File>,
}
fn handle(path: &Path) -> Result<File, String> {
    if path.try_exists().unwrap_or(true) && !valid(path) {
        return Err(INVALID.into());
    }
    File::options()
        .create(true)
        .append(true)
        .read(true)
        .open(path)
        .map_err(|_| ERROR.into())
}
fn writer(root: &Path) -> Result<File, String> {
    let mutex = handle(&root.join("writer"))?;
    mutex.try_lock().map_err(|_| INVALID)?;
    Ok(mutex)
}
const STATE_FILES: [&str; 4] = ["pair.json", "summary.json", "downloads.json", "host.json"];
fn matches_shape<T: for<'de> Deserialize<'de> + Serialize>(data: &Value) -> bool {
    serde_json::from_value::<T>(data.clone())
        .ok()
        .and_then(|t| serde_json::to_value(t).ok())
        .as_ref()
        == Some(data)
}
fn owned_state(root: &Path, name: &str) -> bool {
    let Some(data) = read::<Value>(&root.join(name)) else {
        return false;
    };
    match name {
        "pair.json" => matches_shape::<Pair>(&data),
        "summary.json" => matches_shape::<Status>(&data),
        "downloads.json" => {
            matches_shape::<Receipts>(&data)
                && data.as_object().is_some_and(|o| {
                    o.keys()
                        .all(|k| k.len() == 64 && k.bytes().all(|b| b.is_ascii_hexdigit()))
                })
        }
        "host.json" => {
            data["path"].is_string()
                && data
                    == json!({"name":HOST,"description":"CleanMyWindows","path":data["path"],"type":"stdio","allowed_origins":[ORIGIN]})
        }
        _ => false,
    }
}
// The caller holds the writer lock. Unknown or newer formats remain untouched.
fn remove_state(root: &Path, all: bool) -> u32 {
    let mut skipped = 0;
    for name in STATE_FILES {
        if !all && name != "downloads.json" {
            continue;
        }
        let path = root.join(name);
        if matches!(fs::symlink_metadata(&path),Err(e) if e.kind()==std::io::ErrorKind::NotFound) {
            continue;
        }
        if !owned_state(root, name) || fs::remove_file(&path).is_err() {
            skipped += 1;
        }
    }
    skipped
}
impl Bridge {
    pub fn start(&mut self) -> Result<(), String> {
        if self.lease.is_some() {
            return Ok(());
        }
        let root = base()?;
        if !valid(&root) || !owned_state(&root, "host.json") {
            return Err(INVALID.into());
        }
        let lock = handle(&root.join("alive"))?;
        lock.try_lock().map_err(|_| INVALID)?;
        self.lease = Some(lock);
        Ok(())
    }
    pub fn status(&self) -> Result<Status, String> {
        let root = base()?;
        let info = read::<Pair>(&root.join("pair.json")).unwrap_or_default();
        let mut state = read::<Status>(&root.join("summary.json")).unwrap_or_default();
        state.installed = owned_state(&root, "host.json") && registered(&root.join("host.json"));
        state.path = root.join("extension");
        state.paired = state.installed && !info.key.is_empty();
        if state.paired {
            state.browser = info.browser
        } else {
            state.open = 0;
            state.paused = 0;
            state.duplicates = 0;
            state.timestamp = 0;
            state.browser.clear()
        }
        state.receipts = load_receipts().len();
        state.code = (state.installed && !info.code.is_empty() && info.valid_until > time())
            .then_some(info.code);
        Ok(state)
    }
    pub fn clear_profile(&mut self, all: bool) -> Result<u32, String> {
        let root = base()?;
        if all {
            self.lease = None;
            #[cfg(windows)]
            registration(&root.join("host.json"), false)?;
        }
        if !root.try_exists().map_err(|_| ERROR)? {
            return Ok(0);
        }
        if !valid(&root) {
            return Ok(1);
        }
        let mut skipped = {
            let _guard = writer(&root)?;
            remove_state(&root, all)
        };
        if !all {
            return Ok(skipped);
        }
        let assets = root.join("extension");
        for (name, data) in ASSETS {
            let p = assets.join(name);
            if valid(&p)
                && p.metadata()
                    .is_ok_and(|m| m.is_file() && m.len() == data.len() as u64)
                && fs::read(&p).is_ok_and(|bytes| bytes == data.as_bytes())
            {
                fs::remove_file(p).map_err(|_| ERROR)?
            } else if fs::symlink_metadata(&p).is_ok() {
                skipped += 1;
            }
        }
        for name in ["writer", "alive"] {
            let p = root.join(name);
            if valid(&p) && p.metadata().is_ok_and(|m| m.is_file() && m.len() == 0) {
                let _ = fs::remove_file(p);
            }
        }
        if valid(&assets) {
            let _ = fs::remove_dir(&assets);
        }
        let _ = fs::remove_dir(root);
        Ok(skipped)
    }
    pub fn configure(&mut self, operation: &str) -> Result<Status, String> {
        let root = base()?;
        let manifest = root.join("host.json");
        match operation {
            "status" => {
                if self.lease.is_none() {
                    let _ = self.start();
                }
            }
            "enable" => {
                let parent = root.parent().ok_or(ERROR)?;
                if !parent.exists() {
                    fs::create_dir_all(parent).map_err(|_| ERROR)?
                }
                if !valid(parent) {
                    return Err(ERROR.into());
                }
                if !root.exists() {
                    fs::create_dir(&root).map_err(|_| ERROR)?
                }
                if !valid(&root) {
                    return Err(ERROR.into());
                }
                let _writing = writer(&root)?;
                if STATE_FILES.iter().any(|name| {
                    fs::symlink_metadata(root.join(name)).is_ok() && !owned_state(&root, name)
                }) {
                    return Err(ERROR.into());
                }
                let extension = root.join("extension");
                if !extension.exists() {
                    fs::create_dir(&extension).map_err(|_| ERROR)?
                }
                for (name, data) in ASSETS {
                    write(&extension.join(name), data.as_bytes())?
                }
                let exe = std::env::current_exe().map_err(|_| ERROR)?;
                store(
                    &manifest,
                    &json!({"name":HOST,"description":"CleanMyWindows","path":exe,"type":"stdio","allowed_origins":[ORIGIN]}),
                )?;
                registration(&manifest, true)?;
                self.start()?;
                let mut random = [0u8; 4];
                getrandom::fill(&mut random).map_err(|_| ERROR)?;
                let info = Pair {
                    code: format!("{:08}", u32::from_ne_bytes(random) % 100_000_000),
                    valid_until: time() + 300_000,
                    ..Default::default()
                };
                store(&root.join("pair.json"), &info)?;
                store(&root.join("summary.json"), &Status::default())?;
            }
            "clear" => {
                if valid(&root) {
                    let _writing = writer(&root)?;
                    store(&root.join("downloads.json"), &Receipts::default())?;
                }
            }
            "disable" => {
                if valid(&root) {
                    let _writing = writer(&root)?;
                    self.lease = None;
                    remove_state(&root, true);
                }
                registration(&manifest, false)?;
            }
            "folder" => {
                let dir = root.join("extension");
                if !valid(&dir) {
                    return Err(ERROR.into());
                }
                #[cfg(windows)]
                std::process::Command::new(
                    PathBuf::from(std::env::var_os("SystemRoot").ok_or(ERROR)?)
                        .join("explorer.exe"),
                )
                .arg(dir)
                .spawn()
                .map_err(|_| ERROR)?;
            }
            _ => return Err(INVALID.into()),
        }
        self.status()
    }
}
#[cfg(windows)]
fn providers() -> [String; 2] {
    ["Google\\Chrome", "Microsoft\\Edge"]
        .map(|vendor| format!("Software\\{vendor}\\NativeMessagingHosts\\{HOST}"))
}
#[cfg(windows)]
fn registered(path: &Path) -> bool {
    providers().iter().any(|key| {
        winreg::HKCU
            .open_subkey(key)
            .and_then(|k| k.get_value::<String, _>(""))
            .is_ok_and(|v| Path::new(&v) == path)
    })
}
#[cfg(not(windows))]
fn registered(_: &Path) -> bool {
    false
}
#[cfg(windows)]
fn registration(path: &Path, enable: bool) -> Result<(), String> {
    for key in providers() {
        let existing = winreg::HKCU
            .open_subkey(&key)
            .and_then(|k| k.get_value::<String, _>(""))
            .ok();
        if enable {
            if existing.as_ref().is_some_and(|v| Path::new(v) != path) {
                return Err(ERROR.into());
            }
            let (k, _) = winreg::HKCU.create_subkey(&key).map_err(|_| ERROR)?;
            let exe = std::env::current_exe().map_err(|_| ERROR)?;
            k.set_value("CMWOwner", &exe.to_string_lossy().to_string())
                .map_err(|_| ERROR)?;
            k.set_value("", &path.to_string_lossy().to_string())
                .map_err(|_| ERROR)?;
        } else if existing.as_ref().is_some_and(|v| Path::new(v) == path) {
            use winreg::enums::{KEY_READ, KEY_SET_VALUE};
            let k = winreg::HKCU
                .open_subkey_with_flags(&key, KEY_READ | KEY_SET_VALUE)
                .map_err(|_| ERROR)?;
            if k.get_value::<String, _>("")
                .is_ok_and(|v| Path::new(&v) == path)
            {
                k.delete_value("").map_err(|_| ERROR)?;
                if k.get_value::<String, _>("CMWOwner").is_ok_and(|owner| {
                    std::env::current_exe().is_ok_and(|exe| Path::new(&owner) == exe)
                }) {
                    let _ = k.delete_value("CMWOwner");
                }
                if k.enum_keys().next().is_none() && k.enum_values().next().is_none() {
                    winreg::HKCU.delete_subkey(&key).map_err(|_| ERROR)?;
                }
            }
        }
    }
    Ok(())
}
#[cfg(not(windows))]
fn registration(_: &Path, _: bool) -> Result<(), String> {
    Err("Требуется Windows".into())
}

#[derive(Serialize, Deserialize)]
pub struct Receipt {
    identity: (u64, u64),
    size: u64,
    modified: u64,
    browser: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    messenger: Option<Messenger>,
    t: u64,
}
pub type Receipts = BTreeMap<String, Receipt>;
pub fn load_receipts() -> Receipts {
    base()
        .ok()
        .and_then(|p| read(&p.join("downloads.json")))
        .unwrap_or_default()
}
fn filekey(p: &Path) -> String {
    fingerprint(&crate::protection::normalized(p).to_string_lossy())
}
pub fn origin(entries: &Receipts, p: &Path, m: &fs::Metadata) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    let stamp = entries.get(&filekey(p))?;
    if stamp.size != m.len()
        || crate::stamp(m) != Some(stamp.modified)
        || crate::removal::file_identity(p) != Some(stamp.identity)
    {
        return None;
    }
    let browser = match stamp.browser.as_str() {
        "Chrome" => "Google Chrome",
        "Edge" => "Microsoft Edge",
        _ => return None,
    };
    Some(stamp.messenger.map_or(browser, Messenger::label).to_owned())
}
fn receipt(msg: &Message, root: &Path) -> Result<(), String> {
    let p = &msg.filename;
    let downloads = dirs::download_dir().ok_or(INVALID)?;
    if !local_path(p)
        || !p.starts_with(&downloads)
        || !valid(p)
        || Rules::read(&Rules::config()?)?.for_scope("files").covers(p)
    {
        return Err(INVALID.into());
    }
    let meta = fs::symlink_metadata(p).map_err(|_| INVALID)?;
    if !meta.is_file() || meta.len() != msg.bytes || msg.bytes == 0 {
        return Err(INVALID.into());
    }
    let receipt = Receipt {
        identity: crate::removal::file_identity(p).ok_or(INVALID)?,
        size: msg.bytes,
        modified: stamp(&meta).ok_or(INVALID)?,
        browser: msg.browser.clone(),
        messenger: msg.messenger,
        t: time(),
    };
    let file = root.join("downloads.json");
    let mut old = read::<Receipts>(&file).unwrap_or_default();
    if old.len() >= 4000 {
        if let Some(key) = old.iter().min_by_key(|(_, r)| r.t).map(|(k, _)| k.clone()) {
            old.remove(&key);
        }
    }
    old.insert(filekey(p), receipt);
    store(&file, &old)
}
fn dispatch(input: &[u8], root: &Path) -> Result<Value, String> {
    let msg: Message = serde_json::from_slice(input).map_err(|_| INVALID)?;
    if msg.protocol != VERSION {
        return Ok(json!({"status":"mismatch"}));
    }
    if !matches!(msg.browser.as_str(), "Chrome" | "Edge") {
        return Err(INVALID.into());
    }
    if !valid(root) || !valid(&root.join("alive")) {
        return Ok(json!({"status":"offline"}));
    }
    let _writing = writer(root)?;
    let lease = handle(&root.join("alive"))?;
    match lease.try_lock() {
        Err(std::fs::TryLockError::WouldBlock) => (),
        _ => return Ok(json!({"status":"offline"})),
    }
    let path = root.join("pair.json");
    let info = read::<Pair>(&path).ok_or(INVALID)?;
    if msg.action == "pair" {
        if info.valid_until < time()
            || msg.code.len() != 8
            || msg.code != info.code
            || !info.key.is_empty()
        {
            return Err(INVALID.into());
        }
        let mut b = [0u8; 32];
        getrandom::fill(&mut b).map_err(|_| ERROR)?;
        let pair = hex(&b);
        store(
            &path,
            &Pair {
                key: fingerprint(&pair),
                browser: msg.browser,
                ..Default::default()
            },
        )?;
        return Ok(json!({"status":"paired","pair":pair}));
    }
    if info.browser != msg.browser || msg.pair.len() != 64 || fingerprint(&msg.pair) != info.key {
        return Err(INVALID.into());
    }
    match msg.action.as_str() {
        "summary" if msg.open <= 100000 && msg.paused <= msg.open && msg.duplicates <= msg.open => {
            store(
                &root.join("summary.json"),
                &Status {
                    open: msg.open,
                    paused: msg.paused,
                    duplicates: msg.duplicates,
                    timestamp: time(),
                    ..Default::default()
                },
            )?
        }
        "download" => receipt(&msg, root)?,
        "unpair" => {
            store(&path, &Pair::default())?;
            store(&root.join("summary.json"), &Status::default())?;
        }
        "check" => (),
        _ => return Err(INVALID.into()),
    }
    Ok(json!({"status":"paired"}))
}
pub fn native_request() -> bool {
    let Some(origin) = std::env::args_os().nth(1) else {
        return false;
    };
    if !origin.to_string_lossy().starts_with("chrome-extension://") {
        return false;
    }
    if origin != ORIGIN {
        return true;
    }
    let _ = exchange(std::io::stdin().lock(), std::io::stdout().lock());
    true
}
fn exchange(mut input: impl Read, mut output: impl Write) -> std::io::Result<()> {
    let mut size = [0; 4];
    input.read_exact(&mut size)?;
    let length = u32::from_le_bytes(size) as usize;
    if length == 0 || length > 32768 {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    let mut body = vec![0u8; length];
    input.read_exact(&mut body)?;
    let response = base()
        .and_then(|p| dispatch(&body, &p))
        .unwrap_or_else(|_| json!({"status":"denied"}))
        .to_string();
    output.write_all(&(response.len() as u32).to_le_bytes())?;
    output.write_all(response.as_bytes())?;
    output.flush()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_reset_preserves_foreign_files_with_matching_names() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        store(
            &dir.join("host.json"),
            &json!({"name":"other","path":"other.exe"}),
        )
        .unwrap();
        store(&dir.join("pair.json"), &Pair::default()).unwrap();
        store(&dir.join("summary.json"), &json!({"status":"personal"})).unwrap();
        store(&dir.join("downloads.json"), &Receipts::default()).unwrap();
        assert_eq!(remove_state(&dir, false), 0);
        assert!(dir.join("pair.json").exists() && !dir.join("downloads.json").exists());
        assert_eq!(remove_state(&dir, true), 2);
        assert!(dir.join("host.json").exists() && dir.join("summary.json").exists());
        assert!(!dir.join("pair.json").exists());
    }
    #[test]
    fn wrong_version_unpaired_and_closed_remain_distinct() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        let run = |value: Value| dispatch(value.to_string().as_bytes(), &dir);
        assert_eq!(run(json!({"protocol":9})).unwrap()["status"], "mismatch");
        assert_eq!(
            run(json!({"protocol":1,"browser":"Chrome","action":"check"})).unwrap()["status"],
            "offline"
        );
        let lease = handle(&dir.join("alive")).unwrap();
        lease.try_lock().unwrap();
        let mut challenge = Pair {
            code: "12345678".into(),
            valid_until: time() + 10000,
            ..Default::default()
        };
        store(&dir.join("pair.json"), &challenge).unwrap();
        let request = json!({"protocol":1,"browser":"Chrome","action":"pair","code":"12345678"});
        let pair = run(request.clone()).unwrap()["pair"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(run(request.clone()).is_err());
        assert!(run(json!({"protocol":1,"browser":"Edge","action":"check","pair":pair})).is_err());
        assert!(run(json!({"protocol":1,"browser":"Chrome","action":"summary","pair":pair,"open":1,"urls":["private"]})).is_err());
        assert!(run(json!({"protocol":1,"browser":"Chrome","action":"summary","pair":pair,"open":3,"paused":1})).is_ok());
        {
            let _changing = writer(&dir).unwrap();
            assert!(
                run(json!({"protocol":1,"browser":"Chrome","action":"check","pair":pair})).is_err()
            );
        }
        let unpair = json!({"protocol":1,"browser":"Chrome","action":"unpair","pair":pair});
        assert!(run(unpair.clone()).is_ok());
        assert!(run(unpair).is_err());
        assert_eq!(read::<Status>(&dir.join("summary.json")).unwrap().open, 0);
        challenge.valid_until = 1;
        store(&dir.join("pair.json"), &challenge).unwrap();
        assert!(run(request).is_err());
    }
    #[test]
    fn download_origin_requires_same_file_and_version() {
        let d = tempfile::tempdir().unwrap();
        let file = d.path().join("f");
        fs::write(&file, b"fixture").unwrap();
        let meta = fs::metadata(&file).unwrap();
        let mut map = Receipts::default();
        map.insert(
            filekey(&file),
            Receipt {
                identity: crate::removal::file_identity(&file).unwrap(),
                modified: stamp(&meta).unwrap(),
                size: meta.len(),
                browser: "Edge".into(),
                messenger: None,
                t: 1,
            },
        );
        assert_eq!(
            origin(&map, &file, &meta).as_deref(),
            Some("Microsoft Edge")
        );
        let old = serde_json::to_value(&map).unwrap();
        assert!(old[&filekey(&file)].get("messenger").is_none());
        map.get_mut(&filekey(&file)).unwrap().messenger = Some(Messenger::Telegram);
        assert_eq!(origin(&map, &file, &meta).as_deref(), Some("Telegram Web"));
        assert!(serde_json::from_value::<Message>(
            json!({"messenger":"https://example.test/secret"})
        )
        .is_err());
        assert!(
            serde_json::from_value::<Message>(json!({"url":"https://example.test/secret"}))
                .is_err()
        );
        let copy = d.path().join("copy");
        fs::copy(&file, &copy).unwrap();
        assert!(origin(&map, &copy, &fs::metadata(&copy).unwrap()).is_none());
        fs::write(&file, b"new").unwrap();
        assert!(origin(&map, &file, &fs::metadata(&file).unwrap()).is_none());
        assert!(exchange(&100000u32.to_le_bytes()[..], vec![]).is_err());
    }
}
