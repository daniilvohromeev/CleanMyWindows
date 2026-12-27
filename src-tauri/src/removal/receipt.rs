use super::{platform, shared, Entry, Plan, Product, ResultInfo, Trace};
use crate::{ordinary, physical, stamp, valid};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Serialize)]
pub(super) struct Part {
    id: String,
    size: u64,
    purpose: &'static str,
}
#[derive(Serialize)]
pub(super) struct ResultLine {
    pub id: String,
    pub path: PathBuf,
    pub status: &'static str,
    pub size: u64,
    pub selected: bool,
}
pub(super) fn identity(path: &Path) -> Option<(u64, u64)> {
    let mut options = fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES,
        };
        options
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT);
    }
    #[cfg(not(windows))]
    options.read(true);
    physical(&options.open(path).ok()?).ok()
}

impl Entry {
    pub(super) fn part(&self, group: usize, index: usize, trace: &Trace) -> Part {
        let path = self.path.strip_prefix(&trace.path).unwrap_or(&self.path);
        let has = |names: &[&str]| {
            path.iter()
                .any(|c| names.iter().any(|n| c.eq_ignore_ascii_case(n)))
        };
        let purpose = if has(&[
            "Saves",
            "savegames",
            "Saved Games",
            "Documents",
            "User Data",
            "Profiles",
            "Local Storage",
            "Preferences",
            "User",
            "Settings",
        ]) || path.extension().is_some_and(|ext| {
            [
                "sav", "doc", "docx", "png", "jpg", "db", "sqlite", "key", "json",
            ]
            .iter()
            .any(|x| ext.eq_ignore_ascii_case(x))
        }) {
            "personal"
        } else if has(&[
            "Cache",
            "GPUCache",
            "DawnCache",
            "Code Cache",
            "ShaderCache",
        ]) {
            "cache"
        } else if has(&["logs", "CrashDumps"])
            || path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("log"))
        {
            "logs"
        } else if trace.kind == "Установка" {
            "install"
        } else {
            "profile"
        };
        Part {
            id: format!("{group}:{index}"),
            size: self.size,
            purpose,
        }
    }
    fn check(&self) -> Result<(), &'static str> {
        let meta = fs::symlink_metadata(&self.path).map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => "native",
            io::ErrorKind::PermissionDenied => "denied",
            _ => "unverified",
        })?;
        if !ordinary(&meta) || !valid(&self.path) || self.dir != meta.is_dir() {
            return Err("changed");
        }
        let id = identity(&self.path).ok_or("denied")?;
        if self.identity != Some(id)
            || (!self.dir && (self.size != meta.len() || Some(self.modified) != stamp(&meta)))
        {
            return Err("changed");
        }
        Ok(())
    }
    fn outcome(&self, eligible: bool, existing: bool, shared: bool) -> &'static str {
        if shared {
            return "other";
        }
        if let Err(status) = self.check() {
            return status;
        }
        if !existing {
            return "unverified";
        }
        if !eligible {
            return "kept";
        }
        let result = if self.dir {
            fs::remove_dir(&self.path)
        } else {
            crate::delete_file(&self.path)
        };
        match result {
            Ok(()) => "cleaned",
            Err(e) if e.kind() == io::ErrorKind::PermissionDenied => "denied",
            Err(e) if e.kind() == io::ErrorKind::NotFound => "native",
            _ => "remaining",
        }
    }
}
impl Plan {
    pub(super) fn valid_selection(&self, ids: &HashSet<String>) -> bool {
        if ids.is_empty() {
            return true;
        }
        let mut valid = HashSet::new();
        for (i, t) in self.traces.iter().enumerate() {
            valid.insert(i.to_string());
            if t.registry.is_none() {
                for (j, e) in t.entries.iter().enumerate() {
                    if !e.dir {
                        valid.insert(format!("{i}:{j}"));
                    }
                }
            }
        }
        ids.is_subset(&valid)
    }
    pub(super) fn reconcile(&self, fresh: &[Trace], current: &[Product]) -> ResultInfo {
        let mut out = ResultInfo::default();
        let mut original = HashSet::new();
        let mut new: HashMap<_, _> = fresh.iter().map(|t| ((&t.path, &t.kind), t)).collect();
        for (i, t) in self.traces.iter().enumerate() {
            let found = new.remove(&(&t.path, &t.kind));
            let whole = self.approved.contains(&i.to_string());
            let other = shared(&t.path, &self.app, current);
            if let Some(binding) = &t.registry {
                let status = if other {
                    "other"
                } else if found.is_some_and(|v| v.registry.as_ref() != Some(binding)) {
                    "changed"
                } else if found.is_none() {
                    platform::state(binding).unwrap_or("unverified")
                } else if !whole {
                    "kept"
                } else if platform::unlink(binding) {
                    "cleaned"
                } else {
                    platform::state(binding).unwrap_or("remaining")
                };
                out.removed += usize::from(status == "cleaned");
                out.lines.push(ResultLine {
                    id: i.to_string(),
                    path: t.path.clone(),
                    status,
                    selected: whole,
                    size: 0,
                });
                continue;
            }
            let present = found
                .map(|f| f.entries.iter().map(|e| &e.path).collect::<HashSet<_>>())
                .unwrap_or_default();
            let only_folders = t.entries.iter().all(|e| e.dir);
            for (j, e) in t.entries.iter().enumerate() {
                original.insert(&e.path);
                let id = format!("{i}:{j}");
                let selected = whole || self.approved.contains(&id);
                let status = if e.path.starts_with(&t.path) {
                    e.outcome(selected, present.contains(&e.path), other)
                } else {
                    "unverified"
                };
                // Parent folders are only removed for a fully approved tree,
                // using non-recursive removal after the reviewed children.
                if e.dir && !(only_folders && e.path == t.path) {
                    continue;
                }
                out.removed += usize::from(status == "cleaned");
                out.lines.push(ResultLine {
                    id,
                    path: e.path.clone(),
                    status,
                    size: e.size,
                    selected,
                });
            }
        }
        for (i, t) in fresh.iter().enumerate() {
            if t.registry.is_some() && new.contains_key(&(&t.path, &t.kind)) {
                out.lines.push(ResultLine {
                    id: format!("new:{i}"),
                    path: t.path.clone(),
                    status: "new",
                    size: 0,
                    selected: false,
                });
            }
            for (j, e) in t.entries.iter().enumerate() {
                if !e.dir && !original.contains(&e.path) {
                    out.lines.push(ResultLine {
                        id: format!("new:{i}:{j}"),
                        path: e.path.clone(),
                        status: "new",
                        size: e.size,
                        selected: false,
                    });
                }
            }
        }
        out
    }
}
