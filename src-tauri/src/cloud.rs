// OneDrive Files On-Demand. Read attributes only. A release request never calls
// remove_file and never accepts a path from the webview.
use crate::{now, stamp, Item, Outcome, Report};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct CloudInfo {
    pub root: PathBuf,
    pub status: String,
}

#[derive(Clone, Copy)]
struct Attr {
    flags: u32,
    cloud: bool,
    in_sync: bool,
}
#[cfg(windows)]
fn sync_flag(flags: u32, tag: u32) -> bool {
    use windows_sys::core::{s, w};
    use windows_sys::Win32::System::LibraryLoader::{
        GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32,
    };
    // Cloud Files may be unavailable on older Windows editions. In that case
    // show the inventory, but never offer an unverified placeholder for release.
    type State = unsafe extern "system" fn(u32, u32) -> u32;
    static CHECK: std::sync::OnceLock<Option<State>> = std::sync::OnceLock::new();
    let function = CHECK.get_or_init(|| unsafe {
        let dll = LoadLibraryExW(
            w!("cldapi.dll"),
            std::ptr::null_mut(),
            LOAD_LIBRARY_SEARCH_SYSTEM32,
        );
        if dll.is_null() {
            return None;
        }
        let f = GetProcAddress(dll, s!("CfGetPlaceholderStateFromAttributeTag"))?;
        Some(std::mem::transmute::<
            unsafe extern "system" fn() -> isize,
            State,
        >(f))
    });
    function.is_some_and(|check| {
        let state = unsafe { check(flags, tag) };
        state != u32::MAX && state & 0x09 == 0x09 && state & 0x30 == 0
    })
}
#[cfg(windows)]
fn attrs(p: &Path) -> Option<Attr> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::{
        Foundation::INVALID_HANDLE_VALUE,
        Storage::FileSystem::{FindClose, FindFirstFileW, WIN32_FIND_DATAW},
    };
    let path: Vec<_> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    // No wildcards: p is an existing entry in an enumerated sync root.
    if p.to_string_lossy().contains(['*', '?']) {
        return None;
    }
    unsafe {
        let mut data: WIN32_FIND_DATAW = std::mem::zeroed();
        let handle = FindFirstFileW(path.as_ptr(), &mut data);
        if handle == INVALID_HANDLE_VALUE {
            return None;
        }
        FindClose(handle);
        let flags = data.dwFileAttributes;
        let cloud = data.dwReserved0 & 0xffff0fff == 0x9000001a;
        Some(Attr {
            flags,
            cloud,
            in_sync: cloud && sync_flag(flags, data.dwReserved0),
        })
    }
}
#[cfg(not(windows))]
fn attrs(_: &Path) -> Option<Attr> {
    None
}

pub fn roots() -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut dirs: Vec<_> = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .collect();
    #[cfg(windows)]
    {
        if let Ok(accounts) = winreg::HKCU.open_subkey(r"Software\Microsoft\OneDrive\Accounts") {
            for name in accounts.enum_keys().flatten() {
                if let Ok(folder) = accounts
                    .open_subkey(&name)
                    .and_then(|k| k.get_value::<String, _>("UserFolder"))
                {
                    dirs.push(PathBuf::from(folder))
                }
            }
        }
    }
    dirs.retain(|p| {
        crate::protection::local_path(p)
            && p.parent().is_some()
            && directory(p)
            && seen.insert(p.to_string_lossy().to_lowercase())
    });
    dirs
}
fn directory(p: &Path) -> bool {
    attrs(p).is_some_and(|a| a.flags & 0x10 != 0 && (a.flags & 0x400 == 0 || a.cloud))
}
fn status(a: Attr) -> &'static str {
    if a.flags & (0x10 | 0x4) != 0 {
        return "unknown";
    }
    if a.flags & 0x80000 != 0 {
        return "pinned";
    }
    if a.cloud && a.flags & (0x1000 | 0x40000 | 0x400000) != 0 {
        return "online";
    }
    if !a.cloud || !a.in_sync || a.flags & 0x100000 != 0 {
        return "unknown";
    }
    "local"
}
fn local(p: &Path) -> bool {
    attrs(p).is_some_and(|a| status(a) == "local")
}
pub fn list(stop: &AtomicBool, event: impl Fn(usize, &str)) -> Result<Report, String> {
    let mut dirs = roots()
        .into_iter()
        .map(|p| (p.clone(), p))
        .collect::<Vec<_>>();
    if dirs.is_empty() {
        return Err("Папка OneDrive не найдена. Подключите OneDrive в Windows.".into());
    }
    let mut out = Report::default();
    let epoch = now();
    let mut seen = HashSet::new();
    while let Some((root, dir)) = dirs.pop() {
        if !directory(&dir) {
            out.skipped += 1;
            continue;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            out.skipped += 1;
            continue;
        };
        for entry in entries {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            let Ok(e) = entry else {
                out.skipped += 1;
                continue;
            };
            let p = e.path();
            if !seen.insert(p.to_string_lossy().to_lowercase()) {
                continue;
            }
            let Some(attr) = attrs(&p) else {
                out.skipped += 1;
                continue;
            };
            if attr.flags & 0x400 != 0 && !attr.cloud {
                out.skipped += 1;
                continue;
            }
            if attr.flags & 0x10 != 0 {
                dirs.push((root.clone(), p));
                continue;
            }
            out.checked += 1;
            if out.checked % 100 == 0 {
                event(out.checked, "cloud")
            }
            if out.checked > 100000 {
                out.limited = true;
                return Ok(out);
            }
            if p.to_str().is_none() {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&p) else {
                out.skipped += 1;
                continue;
            };
            let Some(modified) = stamp(&meta) else {
                continue;
            };
            if meta.len() > 0 {
                out.files.push(Item {
                    locked: false,
                    profile: None,
                    cloud: Some(CloudInfo {
                        root: root.clone(),
                        status: status(attr).into(),
                    }),
                    id: format!("{epoch}-{}", out.checked),
                    path: p,
                    kind: "cloud".into(),
                    size: meta.len(),
                    modified,
                    group: None,
                    hash: None,
                    staged: None,
                })
            }
        }
    }
    Ok(out)
}
pub fn release(
    files: &mut Vec<Item>,
    ids: &HashSet<String>,
    rules: &crate::protection::Rules,
) -> Outcome {
    let roots = roots();
    let mut result = Outcome::default();
    files.retain(|i| {
        if rules.covers(&i.path) {
            if ids.contains(&i.id) {
                result.errors.insert(i.id.clone(), "protected");
            }
            return true;
        }
        if i.kind != "cloud" || !ids.contains(&i.id) {
            return true;
        }
        if i.cloud.as_ref().is_none_or(|c| c.status != "local") || !local(&i.path) {
            result.errors.insert(i.id.clone(), "unsynced");
            return true;
        }
        if !roots.iter().any(|r| {
            i.path.starts_with(r)
                && i.path
                    .ancestors()
                    .skip(1)
                    .take_while(|a| a.starts_with(r))
                    .all(directory)
        }) {
            return true;
        }
        if !fs::symlink_metadata(&i.path)
            .is_ok_and(|m| m.len() == i.size && stamp(&m) == Some(i.modified))
        {
            return true;
        }
        #[cfg(windows)]
        {
            use std::{os::windows::process::CommandExt, process::Command};
            if let Some(root) = std::env::var_os("SystemRoot") {
                let ok = Command::new(PathBuf::from(root).join("System32/attrib.exe"))
                    .arg("+u")
                    .arg(&i.path)
                    .creation_flags(0x08000000)
                    .output()
                    .is_ok_and(|v| v.status.success());
                if ok && attrs(&i.path).is_some_and(|a| a.cloud && a.flags & 0x101000 != 0) {
                    result.success.push(i.id.clone());
                    return false;
                }
            }
        }
        true
    });
    result.failed = ids.len() - result.success.len();
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_synced_resident_data_can_be_released() {
        let mut a = Attr {
            flags: 0x400,
            cloud: true,
            in_sync: true,
        };
        assert_eq!(status(a), "local");
        a.in_sync = false;
        assert_eq!(status(a), "unknown");
        a.flags |= 0x1000;
        assert_eq!(status(a), "online");
        a.flags |= 0x80000;
        assert_eq!(status(a), "pinned");
        assert_eq!(
            status(Attr {
                flags: 0,
                cloud: false,
                in_sync: true
            }),
            "unknown"
        );
    }
}
