// OneDrive Files On-Demand. Read attributes only. A release request never calls
// remove_file and never accepts a path from the webview.
use crate::{now, stamp, Item, Outcome, Report};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
#[cfg(windows)]
fn attrs(p: &Path) -> Option<(u32, bool)> {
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
        Some((
            data.dwFileAttributes,
            data.dwReserved0 & 0xffff0fff == 0x9000001a,
        ))
    }
}
#[cfg(not(windows))]
fn attrs(_: &Path) -> Option<(u32, bool)> {
    None
}

fn roots() -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .filter(|p| {
            p.is_absolute()
                && p.parent().is_some()
                && p.is_dir()
                && seen.insert(p.to_string_lossy().to_lowercase())
        })
        .collect()
}
fn directory(p: &Path) -> bool {
    attrs(p).is_some_and(|(flags, cloud)| flags & 0x10 != 0 && (flags & 0x400 == 0 || cloud))
}
fn local(p: &Path) -> bool {
    attrs(p).is_some_and(|(f, cloud)| {
        cloud && f & (0x10 | 0x4 | 0x1000 | 0x40000 | 0x80000 | 0x100000 | 0x400000) == 0
    })
}
pub fn list(stop: &AtomicBool, event: impl Fn(usize, &str)) -> Result<Report, String> {
    let mut dirs = roots();
    if dirs.is_empty() {
        return Err("Папка OneDrive не найдена. Подключите OneDrive в Windows.".into());
    }
    let mut out = Report::default();
    let epoch = now();
    while let Some(dir) = dirs.pop() {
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
            if directory(&p) {
                dirs.push(p);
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
            if !local(&p) || p.to_str().is_none() {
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
        if i.kind != "cloud" || !ids.contains(&i.id) || !local(&i.path) {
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
                if ok && attrs(&i.path).is_some_and(|(f, cloud)| cloud && f & 0x101000 != 0) {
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
