// OneDrive Files On-Demand. Read attributes only. A release request never calls
// remove_file and never accepts a path from the webview.
pub mod accounts;
pub(crate) mod correlation;
pub mod receipt;
use crate::{now, protection::Rules, stamp, Coverage, Item, Report};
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
    pub account: String,
    pub provider: String,
    pub local_bytes: Option<u64>,
    #[serde(skip)]
    pub(crate) placeholder_id: Option<(i64, i64)>,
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
    if p.to_string_lossy()
        .trim_start_matches(r"\\?\")
        .contains(['*', '?'])
    {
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

pub(crate) fn placeholder(p: &Path) -> bool {
    attrs(p).is_some_and(|a| a.cloud)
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
pub fn list(
    account: accounts::Account,
    stop: &AtomicBool,
    rules: &Rules,
    limit: usize,
    event: impl Fn(usize, &str),
) -> Result<Report, String> {
    let mut out = Report {
        sync: Some(account.clone()),
        limit,
        ..Default::default()
    };
    let epoch = now();
    let mut seen = HashSet::new();
    {
        let root = account.root.clone();
        let mut row = Coverage {
            kind: "cloud".into(),
            path: root.clone(),
            status: "complete",
            ..Default::default()
        };
        let mut dirs = vec![root.clone()];
        'walk: while let Some(dir) = dirs.pop() {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            if rules.covers(&dir) {
                row.excluded += 1;
                if dir == root {
                    row.status = "excluded"
                }
                continue;
            }
            if !directory(&dir) {
                if dir == root && matches!(dir.try_exists(), Ok(false)) {
                    row.status = "absent"
                } else {
                    if dir == root {
                        row.status = "denied"
                    }
                    row.skipped += 1
                }
                continue;
            }
            let Ok(entries) = fs::read_dir(&dir) else {
                row.skipped += 1;
                if dir == root {
                    row.status = "denied"
                }
                continue;
            };
            for entry in entries {
                if stop.load(Ordering::Relaxed) {
                    return Err("Проверка остановлена".into());
                }
                let Ok(e) = entry else {
                    row.skipped += 1;
                    continue;
                };
                let p = e.path();
                if rules.covers(&p) {
                    row.excluded += 1;
                    continue;
                }
                if !seen.insert(p.to_string_lossy().to_lowercase()) {
                    continue;
                }
                let Some(attr) = attrs(&p) else {
                    row.skipped += 1;
                    continue;
                };
                if attr.flags & 0x400 != 0 && !attr.cloud {
                    row.excluded += 1;
                    continue;
                }
                if attr.flags & 0x10 != 0 {
                    dirs.push(p);
                    continue;
                }
                out.checked += 1;
                row.checked += 1;
                if out.checked.is_multiple_of(100) {
                    event(out.checked, "cloud")
                }
                let Ok(meta) = fs::symlink_metadata(&p) else {
                    row.skipped += 1;
                    continue;
                };
                let Some(modified) = stamp(&meta) else {
                    row.skipped += 1;
                    continue;
                };
                if p.to_str().is_none() || meta.len() == 0 {
                    continue;
                }
                if out.files.len() >= limit {
                    out.limited = true;
                    row.status = "limit";
                    break 'walk;
                }
                row.candidates += 1;
                let label = status(attr);
                let resident = if account.manual || !attr.cloud || label == "online" {
                    None
                } else {
                    receipt::resident(&p)
                };
                let label = if label == "local" {
                    if resident.is_none_or(|(bytes, _)| bytes == 0) {
                        "unknown"
                    } else if account.release {
                        "local"
                    } else {
                        "resident"
                    }
                } else {
                    label
                };
                out.files.push(Item {
                    created: crate::timestamp(meta.created()),
                    accessed: crate::timestamp(meta.accessed()),
                    known: None,
                    origin: None,
                    locked: false,
                    profile: None,
                    cloud: Some(CloudInfo {
                        root: root.clone(),
                        status: label.into(),
                        account: account.id.clone(),
                        provider: account.provider.to_owned(),
                        local_bytes: resident.map(|(bytes, _)| bytes),
                        placeholder_id: resident.map(|(_, id)| id),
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
        if row.skipped > 0 && row.status == "complete" {
            row.status = "partial"
        }
        out.skipped += row.skipped;
        out.coverage.push(row);
    }
    Ok(out)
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
