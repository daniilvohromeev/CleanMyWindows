//! Only direct children of the current user's thumbnail cache may be removed.
//! A busy cache is skipped, including when Explorer reopens it after review.
use super::{Asset, Inventory, Rules, STALE};
use crate::{ordinary, physical, stamp, valid, Outcome};
use std::collections::HashSet;
use std::fs::{File, OpenOptions};
use std::path::Path;
pub(super) fn recognized(name: &str) -> bool {
    let Some(suffix) = name
        .strip_prefix("thumbcache_")
        .and_then(|s| s.strip_suffix(".db"))
    else {
        return false;
    };
    matches!(
        suffix,
        "idx" | "custom_stream" | "exif" | "sr" | "wide" | "wide_alternate"
    ) || ((2..=4).contains(&suffix.len()) && suffix.bytes().all(|c| c.is_ascii_digit()))
}
fn open(asset: &Asset) -> Option<File> {
    let expected = asset.identity?;
    let path = &asset.path;
    if !valid(path) || asset.bytes == 0 || crate::volumes::allocated(path)? == 0 {
        return None;
    }
    let mut opt = OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            DELETE, FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ,
        };
        opt.access_mode(DELETE | FILE_GENERIC_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(0);
    }
    #[cfg(not(windows))]
    opt.read(true);
    let handle = opt.open(path).ok()?;
    let meta = handle.metadata().ok()?;
    (meta.is_file()
        && ordinary(&meta)
        && !meta.permissions().readonly()
        && meta.len() == asset.bytes
        && stamp(&meta) == Some(asset.modified)
        && physical(&handle).ok() == Some(expected))
    .then_some(handle)
}
pub(super) fn available(asset: &Asset) -> bool {
    open(asset).is_some()
}
fn erase(asset: &Asset) -> bool {
    let Some(handle) = open(asset) else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            FileDispositionInfo, SetFileInformationByHandle, FILE_DISPOSITION_INFO,
        };
        let decision = FILE_DISPOSITION_INFO { DeleteFile: true };
        let result = unsafe {
            SetFileInformationByHandle(
                handle.as_raw_handle(),
                FileDispositionInfo,
                (&decision as *const FILE_DISPOSITION_INFO).cast(),
                std::mem::size_of_val(&decision) as u32,
            )
        };
        drop(handle);
        result != 0 && matches!(asset.path.try_exists(), Ok(false))
    }
    #[cfg(not(windows))]
    {
        drop(handle);
        crate::delete_file(&asset.path).is_ok()
    }
}
impl Inventory {
    pub fn clean_thumbnails(
        &mut self,
        ids: &HashSet<String>,
        rules: &Rules,
    ) -> Result<Outcome, String> {
        let base = dirs::data_local_dir()
            .ok_or(STALE)?
            .join("Microsoft/Windows/Explorer");
        self.clean_in(&base, ids, rules)
    }
    fn clean_in(
        &mut self,
        base: &Path,
        ids: &HashSet<String>,
        rules: &Rules,
    ) -> Result<Outcome, String> {
        let selected = self
            .rows
            .iter()
            .filter(|f| ids.contains(&f.id))
            .collect::<Vec<_>>();
        if ids.is_empty()
            || selected.len() != ids.len()
            || selected.iter().any(|f| {
                f.locked
                    || f.status != "thumbnails"
                    || f.path.parent() != Some(base)
                    || !recognized(&super::label(&f.path).to_ascii_lowercase())
            })
        {
            return Err(STALE.into());
        }
        let snapshot = crate::upkeep::Snapshot::capture(selected.iter().map(|f| f.path.as_path()));
        let mut out = Outcome::default();
        self.rows.retain(|f| {
            if !ids.contains(&f.id) {
                return true;
            }
            if rules.covers(&f.path) || !erase(f) {
                out.failed += 1;
                out.errors.insert(f.id.clone(), "changed");
                true
            } else {
                out.success.push(f.id.clone());
                false
            }
        });
        out.volumes = snapshot.finish();
        Ok(out)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, sync::atomic::AtomicBool};
    #[test]
    fn only_unchanged_unlocked_thumbnail_databases_can_be_removed() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        for name in [
            "thumbcache_256.db",
            "thumbcache_idx.db",
            "thumbcache_32.db",
            "thumbcache_original.db",
            "iconcache_256.db",
            "thumbcache_256.db.bak",
        ] {
            fs::write(base.join(name), vec![11; 8192]).unwrap();
        }
        fs::hard_link(base.join("iconcache_256.db"), base.join("thumbcache_64.db")).unwrap();
        let mut list = Inventory::default();
        let rules = Rules::default();
        list.cached(&base, "Test", "thumbnails", &rules, &AtomicBool::new(false))
            .unwrap();
        assert_eq!(list.rows.len(), 4);
        let id = |name: &str| {
            list.rows
                .iter()
                .find(|f| f.name == name)
                .unwrap()
                .id
                .clone()
        };
        let locked = id("thumbcache_64.db");
        let ids = HashSet::from([
            id("thumbcache_256.db"),
            id("thumbcache_idx.db"),
            id("thumbcache_32.db"),
        ]);
        assert!(list
            .clean_in(&base, &HashSet::from([locked]), &rules)
            .is_err());
        assert!(list.clean_in(&base.join("wrong"), &ids, &rules).is_err());
        fs::write(base.join("thumbcache_idx.db"), b"new").unwrap();
        fs::rename(base.join("thumbcache_32.db"), base.join("retired")).unwrap();
        fs::write(base.join("thumbcache_32.db"), vec![11; 8192]).unwrap();
        let out = list.clean_in(&base, &ids, &rules).unwrap();
        assert_eq!((out.success.len(), out.failed), (1, 2));
        assert!(!base.join("thumbcache_256.db").exists());
        assert!(base.join("thumbcache_original.db").exists());
        assert!(base.join("thumbcache_32.db").exists());
        assert!(base.join("iconcache_256.db").exists());
    }
}
