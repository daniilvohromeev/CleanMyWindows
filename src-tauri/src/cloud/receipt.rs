// Confirm a retention request only after the same placeholder has no resident
// data. Do not equate attrib's exit status or the UNPINNED bit with reclaimed bytes.
use super::{attrs, directory, stamp, status};
use crate::{protection::Rules, Item, Outcome};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq)]
struct Sample {
    id: (i64, i64),
    bytes: u64,
    synced: bool,
    online: bool,
    pinned: bool,
}
#[cfg(windows)]
fn sample(path: &Path) -> Option<Sample> {
    use std::{
        ffi::c_void,
        os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
    };
    use windows_sys::{
        core::{s, w},
        Win32::{
            Storage::{
                CloudFilters::{
                    CF_IN_SYNC_STATE_IN_SYNC, CF_PIN_STATE_PINNED, CF_PLACEHOLDER_INFO_STANDARD,
                    CF_PLACEHOLDER_STANDARD_INFO,
                },
                FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES},
            },
            System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32},
        },
    };
    type Info = unsafe extern "system" fn(*mut c_void, i32, *mut c_void, u32, *mut u32) -> i32;
    static GET: std::sync::OnceLock<Option<Info>> = std::sync::OnceLock::new();
    let get = (*GET.get_or_init(|| unsafe {
        let dll = LoadLibraryExW(
            w!("cldapi.dll"),
            std::ptr::null_mut(),
            LOAD_LIBRARY_SEARCH_SYSTEM32,
        );
        if dll.is_null() {
            return None;
        }
        let f = GetProcAddress(dll, s!("CfGetPlaceholderInfo"))?;
        Some(std::mem::transmute::<
            unsafe extern "system" fn() -> isize,
            Info,
        >(f))
    }))?;
    let attr = attrs(path)?;
    if !attr.cloud {
        return None;
    }
    let file = fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .ok()?;
    // u64 backing provides alignment for LARGE_INTEGER. Identity has variable length.
    let mut buffer = [0u64; 640];
    let mut length = 0u32;
    let ok = unsafe {
        get(
            file.as_raw_handle(),
            CF_PLACEHOLDER_INFO_STANDARD,
            buffer.as_mut_ptr().cast(),
            std::mem::size_of_val(&buffer) as u32,
            &mut length,
        )
    };
    if ok != 0
        || (length as usize) < std::mem::offset_of!(CF_PLACEHOLDER_STANDARD_INFO, FileIdentity)
    {
        return None;
    }
    let info = unsafe { &*buffer.as_ptr().cast::<CF_PLACEHOLDER_STANDARD_INFO>() };
    if info.FileId == 0 || info.SyncRootFileId == 0 {
        return None;
    }
    Some(Sample {
        id: (info.FileId, info.SyncRootFileId),
        bytes: info.OnDiskDataSize.try_into().ok()?,
        synced: info.InSyncState == CF_IN_SYNC_STATE_IN_SYNC && info.ModifiedDataSize == 0,
        online: status(attr) == "online",
        pinned: info.PinState == CF_PIN_STATE_PINNED || status(attr) == "pinned",
    })
}
#[cfg(not(windows))]
fn sample(_: &Path) -> Option<Sample> {
    None
}
pub(super) fn resident(path: &Path) -> Option<(u64, (i64, i64))> {
    sample(path)
        .filter(|s| s.synced && !s.online && !s.pinned)
        .map(|s| (s.bytes, s.id))
}
fn reviewed(s: Sample, c: &super::CloudInfo) -> bool {
    s.bytes > 0
        && s.synced
        && !s.online
        && !s.pinned
        && c.placeholder_id == Some(s.id)
        && c.local_bytes == Some(s.bytes)
}
pub fn local_preview(i: &Item, rules: &Rules) -> Option<String> {
    let c = i.cloud.as_ref()?;
    if c.status != "local"
        || c.provider != "OneDrive"
        || !unchanged(i, rules)
        || !super::accounts::list()
            .iter()
            .any(|a| a.id == c.account && a.root == c.root && a.release)
    {
        return None;
    }
    let before = sample(&i.path)?;
    if !reviewed(before, c) || attrs(&i.path).is_none_or(|a| status(a) != "local") {
        return None;
    }
    let thumb = crate::media::cached_picture(&i.path)?;
    let after = sample(&i.path)?;
    (reviewed(after, c) && unchanged(i, rules)).then_some(thumb)
}
fn request(path: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
        std::env::var_os("SystemRoot").is_some_and(|root| {
            Command::new(PathBuf::from(root).join("System32/attrib.exe"))
                .arg("+u")
                .arg(path)
                .creation_flags(0x08000000)
                .output()
                .is_ok_and(|v| v.status.success())
        })
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        false
    }
}
pub(super) fn unchanged(i: &Item, rules: &Rules) -> bool {
    !rules.covers(&i.path)
        && i.cloud.as_ref().is_some_and(|c| {
            i.path.starts_with(&c.root)
                && i.path
                    .ancestors()
                    .skip(1)
                    .take_while(|a| a.starts_with(&c.root))
                    .all(directory)
        })
        && fs::symlink_metadata(&i.path)
            .is_ok_and(|m| m.is_file() && m.len() == i.size && stamp(&m) == Some(i.modified))
}
fn confirmed(before: Sample, after: Option<Sample>) -> Result<Option<u64>, &'static str> {
    match after {
        Some(a) if a.id != before.id || a.pinned => Err("changed"),
        Some(a) if a.online && a.synced && a.bytes == 0 => Ok(Some(before.bytes)),
        _ => Ok(None),
    }
}
#[derive(Default)]
pub struct Receipts {
    waiting: HashMap<String, (Item, Sample, Instant)>,
}
impl Receipts {
    pub fn release(&mut self, files: &mut [Item], ids: &HashSet<String>, rules: &Rules) -> Outcome {
        let roots = super::accounts::list();
        let mut result = Outcome::default();
        for i in files.iter_mut().filter(|i| ids.contains(&i.id)) {
            let issue = || {
                if rules.covers(&i.path) {
                    return Err("protected");
                }
                if i.kind != "cloud"
                    || !i.cloud.as_ref().is_some_and(|c| {
                        c.status == "local"
                            && c.provider == "OneDrive"
                            && roots
                                .iter()
                                .any(|a| a.id == c.account && a.root == c.root && a.release)
                    })
                    || !unchanged(i, rules)
                    || attrs(&i.path).is_none_or(|a| status(a) != "local")
                {
                    return Err("changed");
                }
                let before = sample(&i.path)
                    .filter(|s| s.synced && s.bytes > 0 && !s.pinned && !s.online)
                    .ok_or("unsynced")?;
                if !i.cloud.as_ref().is_some_and(|c| reviewed(before, c)) {
                    return Err("changed");
                }
                if !request(&i.path) {
                    return Err("busy");
                }
                Ok(before)
            };
            match issue() {
                Ok(before) => {
                    if let Some(c) = &mut i.cloud {
                        c.status = "pending".into();
                    }
                    self.waiting
                        .insert(i.id.clone(), (i.clone(), before, Instant::now()));
                    result.pending.push(i.id.clone());
                }
                Err(reason) => {
                    result.errors.insert(i.id.clone(), reason);
                }
            }
        }
        result.failed = ids.len().saturating_sub(result.pending.len());
        result
    }
    pub fn check(&mut self, files: &mut [Item], ids: &HashSet<String>, rules: &Rules) -> Outcome {
        let mut out = Outcome::default();
        let mut changes = HashMap::new();
        for id in ids {
            let Some((i, before, start)) = self.waiting.get(id) else {
                out.errors.insert(id.clone(), "missing");
                continue;
            };
            let result = if rules.covers(&i.path) {
                Err("protected")
            } else if !unchanged(i, rules) {
                Err("changed")
            } else {
                confirmed(*before, sample(&i.path))
            };
            let status = match result {
                Ok(Some(bytes)) => {
                    out.success.push(id.clone());
                    out.confirmed.insert(id.clone(), bytes);
                    "online"
                }
                Ok(None) if start.elapsed() < Duration::from_secs(900) => {
                    out.pending.push(id.clone());
                    continue;
                }
                r => {
                    out.errors
                        .insert(id.clone(), r.err().unwrap_or("unconfirmed"));
                    "unknown"
                }
            };
            changes.insert(id.clone(), status);
            self.waiting.remove(id);
        }
        for i in files {
            if let (Some(s), Some(c)) = (changes.get(&i.id), &mut i.cloud) {
                c.status = (*s).into();
            }
        }
        out.failed = out.errors.len();
        out
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wait_for_same_synced_and_empty_placeholder() {
        let s = Sample {
            id: (1, 9),
            bytes: 155,
            synced: true,
            online: false,
            pinned: false,
        };
        let cloud = super::super::CloudInfo {
            provider: "OneDrive".into(),
            account: "one".into(),
            status: "local".into(),
            root: "root".into(),
            local_bytes: Some(155),
            placeholder_id: Some((1, 9)),
        };
        assert!(reviewed(s, &cloud));
        assert!(!reviewed(Sample { id: (1, 11), ..s }, &cloud));
        assert!(!reviewed(Sample { bytes: 156, ..s }, &cloud));
        assert!(!reviewed(Sample { pinned: true, ..s }, &cloud));
        for sample in [
            None,
            Some(s),
            Some(Sample { online: true, ..s }),
            Some(Sample {
                online: true,
                bytes: 0,
                synced: false,
                ..s
            }),
        ] {
            assert_eq!(confirmed(s, sample), Ok(None));
        }
        let empty = Sample {
            online: true,
            bytes: 0,
            ..s
        };
        assert_eq!(confirmed(s, Some(empty)), Ok(Some(155)));
        assert!(confirmed(
            s,
            Some(Sample {
                id: (2, 9),
                ..empty
            })
        )
        .is_err());
        assert!(confirmed(
            s,
            Some(Sample {
                pinned: true,
                ..empty
            })
        )
        .is_err());
    }
}
