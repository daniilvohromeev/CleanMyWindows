// The inventory uses profile names only. It never requests a WLAN profile
// XML document, a key, a browser session file or the text of a search.
use serde::Serialize;

#[derive(Default, Serialize, Clone)]
pub struct Network {
    pub id: String,
    pub removable: bool,
    pub name: String,
    pub adapter: String,
    pub connected: Option<bool>,
    pub managed: bool,
}
#[derive(Default, Serialize, Clone)]
pub struct Networks {
    pub profiles: Vec<Network>,
    pub denied: bool,
    pub unavailable: bool,
    #[cfg(windows)]
    #[serde(skip)]
    adapters: Vec<[u8; 16]>,
}
#[cfg(not(windows))]
pub fn networks() -> Result<Networks, String> {
    Err("Требуется Windows".into())
}

#[cfg(any(windows, test))]
fn removable(connected: Option<bool>, flags: u32) -> bool {
    // All-user and user profiles only. Reject group policy, unknown flags
    // and all connections whose current state could not be established.
    connected == Some(false) && matches!(flags, 0 | 2)
}
#[cfg(any(windows, test))]
fn profile_id(adapter: &[u8; 16], name: &str, flags: u32) -> String {
    use sha2::{Digest, Sha256};
    let mut hash = Sha256::new();
    hash.update(adapter);
    hash.update(flags.to_le_bytes());
    hash.update(name.as_bytes());
    hash.finalize().iter().map(|b| format!("{b:02x}")).collect()
}
#[cfg(windows)]
pub fn networks() -> Result<Networks, String> {
    read_profiles(None).map(|p| p.0)
}

#[cfg(not(windows))]
pub fn forget(_: &str) -> Result<Networks, String> {
    Err("Требуется Windows".into())
}

#[cfg(windows)]
pub fn forget(id: &str) -> Result<Networks, String> {
    let (_, adapter) = read_profiles(Some(id))?;
    let adapter = adapter.ok_or("Профиль изменился или сеть подключена. Обновите список.")?;
    let result = networks()?;
    if !result.adapters.contains(&adapter) || result.profiles.iter().any(|r| r.id == id) {
        return Err("Не удалось подтвердить удаление профиля Wi-Fi".into());
    }
    Ok(result)
}

// Starting with Windows 11 24H2, reading the current connection may prompt
// for precise location. Do not trigger that dialog just by opening a page.
#[cfg(windows)]
fn connection_status_available() -> bool {
    use windows::{
        core::HSTRING,
        Security::Authorization::AppCapabilityAccess::{AppCapability, AppCapabilityAccessStatus},
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };
    if winreg::HKLM
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .and_then(|k| k.get_value::<String, _>("CurrentBuildNumber"))
        .ok()
        .and_then(|s| s.parse::<u32>().ok())
        .is_some_and(|build| build < 26100)
    {
        return true;
    }
    if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
        return false;
    }
    let approved = AppCapability::Create(&HSTRING::from("wiFiControl"))
        .and_then(|cap| cap.CheckAccess())
        .is_ok_and(|s| s == AppCapabilityAccessStatus::Allowed);
    unsafe { RoUninitialize() };
    approved
}
#[cfg(windows)]
fn read_profiles(remove: Option<&str>) -> Result<(Networks, Option<[u8; 16]>), String> {
    let mut deleted = None;
    use std::{
        ptr::{null, null_mut},
        slice,
    };
    use windows_sys::Win32::{Foundation::HANDLE, NetworkManagement::WiFi::*};
    struct Client(HANDLE);
    impl Drop for Client {
        fn drop(&mut self) {
            unsafe {
                WlanCloseHandle(self.0, null());
            }
        }
    }
    struct Buffer<T>(*mut T);
    impl<T> Drop for Buffer<T> {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { WlanFreeMemory(self.0.cast()) }
            }
        }
    }
    fn string(v: &[u16]) -> String {
        String::from_utf16_lossy(&v[..v.iter().position(|u| *u == 0).unwrap_or(v.len())])
    }
    let mut out = Networks::default();
    let mut raw = null_mut();
    let mut version = 0;
    let mut list = null_mut();
    unsafe {
        let error = WlanOpenHandle(2, null(), &mut version, &mut raw);
        if error != 0 || raw.is_null() {
            return Ok((
                Networks {
                    denied: error == 5,
                    unavailable: true,
                    ..Default::default()
                },
                None,
            ));
        }
        let client = Client(raw);
        let error = WlanEnumInterfaces(client.0, null(), &mut list);
        if error != 0 || list.is_null() {
            return Ok((
                Networks {
                    denied: error == 5,
                    unavailable: true,
                    ..Default::default()
                },
                None,
            ));
        }
        let list = Buffer(list);
        let interfaces = slice::from_raw_parts(
            std::ptr::addr_of!((*list.0).InterfaceInfo).cast::<WLAN_INTERFACE_INFO>(),
            (*list.0).dwNumberOfItems.min(128) as usize,
        );
        out.unavailable = interfaces.is_empty();
        let mut approved = None;
        for iface in interfaces {
            let mut profiles = null_mut();
            let code = WlanGetProfileList(client.0, &iface.InterfaceGuid, null(), &mut profiles);
            if code != 0 || profiles.is_null() {
                out.denied |= code == 5;
                out.unavailable = true;
                continue;
            }
            let profiles = Buffer(profiles);
            let name = if iface.isState == wlan_interface_state_connected
                && !*approved.get_or_insert_with(connection_status_available)
            {
                out.denied = true;
                None
            } else if iface.isState == wlan_interface_state_connected {
                let mut bytes = 0;
                let mut data = null_mut();
                let code = WlanQueryInterface(
                    client.0,
                    &iface.InterfaceGuid,
                    wlan_intf_opcode_current_connection,
                    null(),
                    &mut bytes,
                    &mut data,
                    null_mut(),
                );
                let data = Buffer(data);
                if code == 0
                    && !data.0.is_null()
                    && bytes as usize >= std::mem::size_of::<WLAN_CONNECTION_ATTRIBUTES>()
                {
                    let active =
                        string(&(*data.0.cast::<WLAN_CONNECTION_ATTRIBUTES>()).strProfileName);
                    (!active.is_empty()).then_some(active)
                } else {
                    out.denied |= code == 5;
                    None
                }
            } else if iface.isState == wlan_interface_state_disconnected {
                Some(String::new())
            } else {
                None
            };
            let guid = iface.InterfaceGuid;
            let mut adapter = [0; 16];
            adapter[..4].copy_from_slice(&guid.data1.to_le_bytes());
            adapter[4..6].copy_from_slice(&guid.data2.to_le_bytes());
            adapter[6..8].copy_from_slice(&guid.data3.to_le_bytes());
            adapter[8..].copy_from_slice(&guid.data4);
            if (*profiles.0).dwNumberOfItems <= 4096 {
                out.adapters.push(adapter);
            }
            let rows = slice::from_raw_parts(
                std::ptr::addr_of!((*profiles.0).ProfileInfo).cast::<WLAN_PROFILE_INFO>(),
                (*profiles.0).dwNumberOfItems.min(4096) as usize,
            );
            for item in rows {
                let label = string(&item.strProfileName);
                if !label.is_empty() {
                    let connected = name.as_ref().map(|n| n == &label);
                    let id = profile_id(&adapter, &label, item.dwFlags);
                    let allowed = removable(connected, item.dwFlags)
                        && !label.contains('\u{FFFD}')
                        && item.strProfileName.contains(&0)
                        && out.adapters.contains(&adapter);
                    if remove == Some(&id) && allowed && deleted.is_none() {
                        let code = WlanDeleteProfile(
                            client.0,
                            &iface.InterfaceGuid,
                            item.strProfileName.as_ptr(),
                            null(),
                        );
                        if code != 0 {
                            return Err(
                                "Не удалось удалить профиль Wi-Fi. Проверьте права доступа.".into(),
                            );
                        }
                        deleted = Some(adapter);
                    }
                    out.profiles.push(Network {
                        id,
                        removable: allowed,
                        name: label,
                        adapter: string(&iface.strInterfaceDescription),
                        connected,
                        managed: item.dwFlags & WLAN_PROFILE_GROUP_POLICY != 0,
                    })
                }
            }
        }
    }
    out.profiles
        .sort_by_key(|r| (r.connected != Some(true), r.name.to_lowercase()));
    Ok((out, deleted))
}

#[derive(Clone, Serialize)]
pub struct Access {
    pub id: String,
    pub action: Option<&'static str>,
    #[cfg(windows)]
    #[serde(skip)]
    revision: u64,
    pub group: String,
    pub app: String,
    pub status: &'static str,
    pub desktop: bool,
}
#[derive(Default, Serialize, Clone)]
pub struct Permissions {
    pub rows: Vec<Access>,
    pub missing: Vec<String>,
}
#[cfg(any(windows, test))]
fn permission(value: Option<&str>) -> &'static str {
    match value {
        Some("Allow") => "allowed",
        Some("Deny") => "denied",
        Some("Prompt") => "prompt",
        _ => "unknown",
    }
}
mod access;
pub use access::AccessReview;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn profile_selection_binds_adapter_scope_name_and_connection() {
        let id = profile_id(&[1; 16], "Office", 2);
        assert_ne!(id, profile_id(&[2; 16], "Office", 2));
        assert_ne!(id, profile_id(&[1; 16], "office", 2));
        assert_ne!(id, profile_id(&[1; 16], "Office", 0));
        assert!(removable(Some(false), 2));
        assert!(removable(Some(false), 0));
        assert!(!removable(Some(true), 0));
        assert!(!removable(None, 2));
        assert!(!removable(Some(false), 1));
        assert!(!removable(Some(false), 9));
    }
    #[test]
    fn unavailable_is_not_denied() {
        assert_eq!(permission(None), "unknown");
        assert_eq!(permission(Some("unsupported")), "unknown");
        assert_eq!(permission(Some("Deny")), "denied");
        assert_eq!(permission(Some("Allow")), "allowed");
    }
}

use crate::{protection::Rules, stamp, valid};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

#[derive(Serialize, Clone)]
pub struct Recent {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub target: String,
    pub modified: Option<u64>,
    pub locked: bool,
    #[serde(skip)]
    path: PathBuf,
    #[serde(skip)]
    identity: (u64, u64),
    #[serde(skip)]
    version: u64,
}
fn recent_dir() -> Result<PathBuf, String> {
    dirs::data_dir()
        .map(|d| d.join("Microsoft/Windows/Recent"))
        .ok_or_else(|| "Папка недоступна".into())
}
fn pointer(base: &Path, path: &Path) -> bool {
    path.parent() == Some(base)
        && path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("lnk"))
        && valid(path)
        && fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.len() <= 1024 * 1024)
}
#[cfg(windows)]
fn destination(p: &Path) -> Option<PathBuf> {
    crate::startup::shortcut(p)
}
#[cfg(not(windows))]
fn destination(_p: &Path) -> Option<PathBuf> {
    None
}
fn kind(path: &str) -> &'static str {
    if path.starts_with(r"\\") {
        "network"
    } else if path.to_lowercase().ends_with(".exe") {
        "app"
    } else {
        "document"
    }
}
fn same(p: &Recent, rules: &Rules, pins: Option<&HashSet<String>>) -> bool {
    !p.locked
        && !rules.covers(&p.path)
        && !rules.covers(Path::new(&p.target))
        && pins.is_some_and(|v| !v.contains(&p.target.to_lowercase()))
        && fs::symlink_metadata(&p.path).ok().and_then(|m| stamp(&m)) == Some(p.version)
        && crate::removal::file_identity(&p.path) == Some(p.identity)
}
pub fn recent(pinned: Option<&HashSet<String>>, rules: &Rules) -> Result<Vec<Recent>, String> {
    let base = recent_dir()?;
    if !valid(&base) {
        return Err("Папка недоступна".into());
    }
    let epoch = crate::now();
    let mut out = vec![];
    for entry in fs::read_dir(&base)
        .map_err(|_| "Папка недоступна")?
        .flatten()
        .take(5000)
    {
        let path = entry.path();
        if !pointer(&base, &path) || rules.covers(&path) {
            continue;
        }
        let Some(dest) = destination(&path) else {
            continue;
        };
        let Some(target) = dest.to_str() else {
            continue;
        };
        if rules.covers(&dest)
            || (!target.starts_with(r"\\") && !crate::protection::local_path(&dest))
        {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        let Some(version) = stamp(&meta) else {
            continue;
        };
        let Some(identity) = crate::removal::file_identity(&path) else {
            continue;
        };
        let name = path
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        let locked = meta.permissions().readonly()
            || pinned.is_none_or(|v| v.contains(&target.to_lowercase()));
        out.push(Recent {
            id: format!("{epoch}-{}", out.len()),
            name,
            kind: kind(target).into(),
            target: target.into(),
            modified: crate::timestamp(meta.modified()),
            locked,
            path,
            identity,
            version,
        })
    }
    out.sort_by_key(|r| std::cmp::Reverse(r.modified));
    Ok(out)
}
pub fn remove_recent(
    rows: &mut Vec<Recent>,
    id: &str,
    pins: Option<&HashSet<String>>,
    rules: &Rules,
) -> Result<(), String> {
    let stale = "Запись изменилась. Обновите список.";
    let i = rows.iter().position(|r| r.id == id).ok_or(stale)?;
    let r = &rows[i];
    if !pointer(&recent_dir()?, &r.path)
        || !same(r, rules, pins)
        || destination(&r.path).as_deref() != Some(Path::new(&r.target))
    {
        return Err(stale.into());
    }
    crate::delete_file(&r.path).map_err(|_| stale)?;
    rows.remove(i);
    Ok(())
}
#[cfg(test)]
mod pointer_tests {
    use super::*;
    #[test]
    fn protected_or_changed_pointer_is_not_a_document() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let link = base.join("item.lnk");
        let document = base.join("file.docx");
        fs::write(&link, "test").unwrap();
        fs::write(&document, "document").unwrap();
        let item = Recent {
            id: "id".into(),
            kind: "document".into(),
            name: "file".into(),
            target: document.display().to_string(),
            modified: None,
            locked: false,
            identity: crate::removal::file_identity(&link).unwrap(),
            version: stamp(&fs::metadata(&link).unwrap()).unwrap(),
            path: link.clone(),
        };
        assert!(pointer(&base, &link));
        assert!(!pointer(&base, &document));
        assert!(same(&item, &Rules::default(), Some(&HashSet::new())));
        assert!(!same(&item, &Rules::default(), None));
        assert!(!same(
            &item,
            &Rules::default(),
            Some(&HashSet::from([item.target.to_lowercase()]))
        ));
        assert_eq!(kind(r"\\server\share\report.pdf"), "network");
        fs::remove_file(link).unwrap();
        assert_eq!(fs::read(document).unwrap(), b"document");
        assert!(!same(&item, &Rules::default(), Some(&HashSet::new())));
    }
}
