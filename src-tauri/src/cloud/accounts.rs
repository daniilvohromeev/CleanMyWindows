use crate::{cleanup, protection::local_path};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
const MISSING: &str = "Облачная папка недоступна. Проверьте клиент и выберите источник заново.";

#[derive(Clone, Debug, Serialize)]
pub struct Account {
    pub id: String,
    pub provider: &'static str,
    pub root: PathBuf,
    pub kind: &'static str,
    pub name: String,
    pub active: Option<bool>,
    pub available: bool,
    pub release: bool,
    pub manual: bool,
    pub ambiguous: bool,
    #[serde(skip)]
    identity: Option<(u64, u64)>,
}
fn normalize(path: &Path) -> String {
    crate::protection::normalized(path)
        .to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_owned()
}
#[cfg(any(windows, test))]
fn classify(id: &str) -> Option<&'static str> {
    let name = id.split('!').next()?.to_ascii_lowercase();
    match name.as_str() {
        "onedrive" => Some("OneDrive"),
        "googledrive" | "googledrivefs" | "google drive" => Some("Google Drive"),
        "icloud" | "iclouddrive" | "apple.iclouddrive" | "icloud drive" => Some("iCloud Drive"),
        "dropbox" => Some("Dropbox"),
        _ => None,
    }
}
fn digest(value: &str) -> String {
    Sha256::digest(value.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
pub(super) fn allowed_root(p: &Path) -> bool {
    if !local_path(p) || p.parent().is_none() {
        return false;
    }
    // An ordinary directory or a sync-root placeholder is allowed. No junction
    // or other reparse point on the way to it may redirect the inventory.
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
        let root: Vec<u16> = crate::volumes::anchor(p)
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        if !matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3) {
            return false;
        }
    }
    p.ancestors()
        .take_while(|d| d.parent().is_some())
        .all(super::directory)
}
impl Account {
    fn build(
        provider: &'static str,
        root: PathBuf,
        kind: &'static str,
        key: &str,
        manual: bool,
    ) -> Self {
        let name = root
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let available = allowed_root(&root);
        let identity = if available {
            crate::removal::file_identity(&root)
        } else {
            None
        };
        let id = digest(&format!(
            "{provider}/{key}/{}/{identity:?}",
            normalize(&root)
        ));
        Self {
            id,
            root,
            kind,
            provider,
            name,
            active: None,
            available,
            manual,
            release: false,
            ambiguous: false,
            identity,
        }
    }
    fn check(&self) -> bool {
        self.available
            && allowed_root(&self.root)
            && self.identity == crate::removal::file_identity(&self.root)
    }
}
fn collect(
    out: &mut Vec<Account>,
    provider: &'static str,
    root: PathBuf,
    kind: &'static str,
    key: &str,
) {
    if !local_path(&root) || root.parent().is_none() {
        return;
    }
    let candidate = Account::build(provider, root, kind, key, false);
    // Fallback environment aliases and OS registrations are not additional accounts.
    let specific = provider == "OneDrive" && key.contains('/');
    if out.iter().any(|a| {
        a.id == candidate.id
            || (provider == a.provider
                && normalize(&a.root) == normalize(&candidate.root)
                && !specific
                && (a.kind == kind || kind == "registered" || a.kind == "registered"))
    }) {
        return;
    }
    out.push(candidate);
}
fn guard_roots(accounts: &mut [Account]) {
    let roots: Vec<PathBuf> = accounts
        .iter()
        .map(|a| crate::protection::normalized(&a.root))
        .collect();
    for (i, account) in accounts.iter_mut().enumerate() {
        account.ambiguous = roots.iter().enumerate().any(|(j, other)| {
            i != j && (other.starts_with(&roots[i]) || roots[i].starts_with(other))
        });
        if account.ambiguous {
            account.release = false;
        }
    }
}
#[cfg(windows)]
fn providers(out: &mut Vec<Account>) {
    use windows::{
        Storage::Provider::StorageProviderSyncRootManager,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };
    if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
        return;
    }
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() }
        }
    }
    let _guard = Apartment;
    let Ok(items) = StorageProviderSyncRootManager::GetCurrentSyncRoots() else {
        return;
    };
    for i in 0..items.Size().unwrap_or(0).min(256) {
        let Ok(item) = items.GetAt(i) else { continue };
        let Ok(id) = item.Id() else { continue };
        let key = id.to_string_lossy();
        let Some(provider) = classify(&key) else {
            continue;
        };
        let Ok(folder) = item.Path().and_then(|f| f.Path()) else {
            continue;
        };
        collect(
            out,
            provider,
            folder.to_string_lossy().into(),
            "registered",
            &key,
        );
    }
}
#[cfg(windows)]
fn dropbox(out: &mut Vec<Account>) {
    for data in [dirs::data_local_dir(), dirs::data_dir()]
        .into_iter()
        .flatten()
    {
        let path = data.join("Dropbox/info.json");
        if !crate::valid(&path)
            || !path
                .metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= 256 * 1024)
        {
            continue;
        }
        let Some(json) = std::fs::read(path)
            .ok()
            .and_then(|data| serde_json::from_slice::<serde_json::Value>(&data).ok())
        else {
            continue;
        };
        for k in ["personal", "business"] {
            if let Some(dir) = json[k]["path"].as_str() {
                collect(out, "Dropbox", dir.into(), k, k)
            }
        }
    }
}
pub fn list() -> Vec<Account> {
    let mut out = vec![];
    #[cfg(windows)]
    if let Ok(accounts) = winreg::HKCU.open_subkey(r"Software\Microsoft\OneDrive\Accounts") {
        for name in accounts.enum_keys().flatten() {
            let Ok(key) = accounts.open_subkey(&name) else {
                continue;
            };
            let Ok(folder) = key.get_value::<String, _>("UserFolder") else {
                continue;
            };
            let kind = if name.eq_ignore_ascii_case("personal") {
                "personal"
            } else if name.to_lowercase().starts_with("business") {
                "business"
            } else {
                "registered"
            };
            let binding = key.get_value::<String, _>("cid").unwrap_or_default();
            collect(
                &mut out,
                "OneDrive",
                folder.into(),
                kind,
                &format!("{name}/{binding}"),
            );
        }
    }
    for (key, kind) in [
        ("OneDriveConsumer", "personal"),
        ("OneDriveCommercial", "business"),
        ("OneDrive", "registered"),
    ] {
        if let Some(folder) = std::env::var_os(key) {
            collect(&mut out, "OneDrive", folder.into(), kind, key);
        }
    }
    #[cfg(windows)]
    {
        dropbox(&mut out);
        providers(&mut out);
    }
    let apps = cleanup::running();
    for a in &mut out {
        let client = match a.provider {
            "OneDrive" => "onedrive.exe",
            "Dropbox" => "dropbox.exe",
            "Google Drive" => "googledrivefs.exe",
            _ => continue,
        };
        a.active = apps.as_ref().map(|set| set.contains(client));
        a.release = a.provider == "OneDrive"
            && a.identity.is_some()
            && a.available
            && a.active == Some(true);
    }
    guard_roots(&mut out);
    out.sort_by_key(|a| {
        (
            !a.available,
            a.provider != "OneDrive",
            a.kind != "personal",
            a.name.clone(),
        )
    });
    out
}
pub fn resolve(id: Option<&str>, manual: &[Account]) -> Result<Account, String> {
    list()
        .into_iter()
        .chain(manual.iter().cloned())
        .find(|a| id.is_none_or(|key| a.id == key) && a.check())
        .ok_or_else(|| MISSING.into())
}
pub fn pick(mode: &str) -> Result<Option<Account>, String> {
    let (provider, kind) = match mode {
        "mirror" => ("Google Drive", "mirror"),
        "stream" => ("Google Drive", "stream"),
        "icloud" => ("iCloud Drive", "manual"),
        "dropbox" => ("Dropbox", "manual"),
        _ => return Err(MISSING.into()),
    };
    #[cfg(windows)]
    if let Some(path) = rfd::FileDialog::new().pick_folder() {
        let item = Account::build(provider, path, kind, kind, true);
        return if item.check() {
            Ok(Some(item))
        } else {
            Err(MISSING.into())
        };
    }
    #[cfg(not(windows))]
    let _ = (provider, kind);
    Ok(None)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn overlapping_accounts_are_visible_but_cannot_release_local_data() {
        let mut out = vec![];
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let root = base.join("Drive");
        collect(&mut out, "OneDrive", root.clone(), "personal", "Personal/A");
        collect(
            &mut out,
            "OneDrive",
            root.clone(),
            "business",
            "Business1/B",
        );
        collect(&mut out, "OneDrive", root, "registered", "OneDrive");
        collect(
            &mut out,
            "OneDrive",
            base.join("Drive2"),
            "business",
            "Business2/C",
        );
        collect(
            &mut out,
            "Dropbox",
            base.join("Drive2/Sub"),
            "personal",
            "personal",
        );
        collect(
            &mut out,
            "OneDrive",
            base.join("Clean"),
            "business",
            "Business3/D",
        );
        assert_eq!(out.len(), 5);
        for a in &mut out {
            a.release = true;
        }
        guard_roots(&mut out);
        assert!(out[..4].iter().all(|a| a.ambiguous && !a.release));
        assert!(out.last().is_some_and(|a| !a.ambiguous && a.release));
        assert_ne!(out[0].id, out[1].id);
    }
    #[test]
    fn one_inventory_per_root_and_no_name_inference() {
        let mut out = vec![];
        let d = tempfile::tempdir().unwrap();
        let p = d.path().canonicalize().unwrap();
        collect(
            &mut out,
            "OneDrive",
            p.join("Personal"),
            "personal",
            "first",
        );
        collect(
            &mut out,
            "OneDrive",
            p.join("Personal"),
            "personal",
            "alias",
        );
        collect(&mut out, "OneDrive", p.join("Office"), "business", "second");
        assert_eq!(out.len(), 2);
        assert_ne!(out[0].id, out[1].id);
        assert!(out.iter().all(|a| !a.release));
        assert_eq!(classify("OneDrive!S-1!Personal"), Some("OneDrive"));
        assert_eq!(classify("FalseOneDrive!fake"), None);
        assert_eq!(classify("GoogleDriveFS!one"), Some("Google Drive"));
        assert!(pick("onedrive").is_err());
    }
}
