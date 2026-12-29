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

fn classify(path: &Path, kind: &str) -> &'static str {
    let has = |names: &[&str]| {
        path.iter()
            .any(|c| names.iter().any(|n| c.eq_ignore_ascii_case(n)))
    };
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let extension = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    // An app profile often mixes disposable caches, preferences and unique
    // user content. Explicit user content outranks generic cache names.
    if kind == "Сохранения игр"
        || has(&[
            "saves",
            "savegames",
            "Saved Games",
            "savedata",
            "documents",
            "projects",
            "backups",
            "recovery",
            "wallets",
            "keystore",
            "keys",
            "screenshots",
        ])
        || matches!(
            extension.as_str(),
            "sav"
                | "save"
                | "key"
                | "kdbx"
                | "pfx"
                | "pem"
                | "p12"
                | "wallet"
                | "doc"
                | "docx"
                | "xlsx"
                | "pptx"
                | "odt"
        )
    {
        return "personal";
    }
    if kind == "Дампы программы"
        || has(&["logs", "CrashDumps", "Crashpad", "crashes"])
        || matches!(extension.as_str(), "log" | "dmp" | "mdmp")
    {
        return "logs";
    }
    if kind == "Кэш"
        || has(&[
            "Cache",
            "Caches",
            "GPUCache",
            "DawnCache",
            "Code Cache",
            "ShaderCache",
            "CacheStorage",
            "DawnGraphiteCache",
            "DawnWebGPUCache",
            "GrShaderCache",
            "Cache_Data",
            "Media Cache",
            "Temp",
        ])
    {
        return "cache";
    }
    if kind == "Установка" {
        return "install";
    }
    if matches!(
        name.as_str(),
        "bookmarks"
            | "bookmarks.bak"
            | "cookies"
            | "history"
            | "login data"
            | "local state"
            | "web data"
            | "passwords"
            | "credentials"
            | "sessions"
            | "accounts"
            | "logins.json"
            | "key4.db"
            | "places.sqlite"
            | "cookies.sqlite"
    ) || has(&[
        "User Data",
        "Profiles",
        "IndexedDB",
        "Session Storage",
        "Sessions",
        "User",
        "User Files",
        "storage",
    ]) {
        return "personal";
    }
    if matches!(
        name.as_str(),
        "settings.json"
            | "settings.db"
            | "preferences"
            | "preferences.json"
            | "settings.ini"
            | "preferences.ini"
            | "settings.xml"
            | "config.ini"
    ) {
        return "profile";
    }
    if has(&["Local Storage", "UserData", "ProfilesData"])
        || matches!(
            extension.as_str(),
            "png"
                | "jpg"
                | "jpeg"
                | "heic"
                | "webp"
                | "zip"
                | "7z"
                | "rar"
                | "pdf"
                | "psd"
                | "txt"
                | "md"
                | "rtf"
                | "mp3"
                | "mp4"
                | "mov"
                | "wav"
                | "db"
                | "sqlite"
                | "sqlite3"
                | "json"
                | "csv"
                | "bak"
        )
    {
        return "personal";
    }
    "profile"
}

impl Entry {
    pub(super) fn part(&self, group: usize, index: usize, trace: &Trace) -> Part {
        let path = self.path.strip_prefix(&trace.path).unwrap_or(&self.path);
        let purpose = classify(path, &trace.kind);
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
                } else if found.is_none() && !platform::orphaned_approval(binding) {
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
            // A mixed profile may keep user data while all reviewed files in
            // a cache subdirectory are selected. Only prune that subdirectory.
            let mut selected_parents = HashSet::new();
            let mut kept_parents = HashSet::new();
            if !whole {
                for (j, e) in t.entries.iter().enumerate().filter(|(_, e)| !e.dir) {
                    let parents = if self.approved.contains(&format!("{i}:{j}")) {
                        &mut selected_parents
                    } else {
                        &mut kept_parents
                    };
                    for parent in e
                        .path
                        .ancestors()
                        .skip(1)
                        .take_while(|d| d.starts_with(&t.path))
                    {
                        if !parents.insert(parent) {
                            break;
                        }
                    }
                }
            }
            for (j, e) in t.entries.iter().enumerate() {
                original.insert(&e.path);
                let id = format!("{i}:{j}");
                let selected = whole
                    || self.approved.contains(&id)
                    || (e.dir
                        && selected_parents.contains(e.path.as_path())
                        && !kept_parents.contains(e.path.as_path()));
                let status = if e.path.starts_with(&t.path) {
                    e.outcome(selected, present.contains(&e.path), other)
                } else {
                    "unverified"
                };
                // Empty folders are removed non-recursively, after their
                // children, and do not inflate the reported file count.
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_and_explicit_settings_are_distinct_from_user_content() {
        for (path, expected) in [
            ("User Data/Default/Code Cache/js/index", "cache"),
            ("Profiles/example/GPUCache/texture.png", "cache"),
            ("Logs/session.log", "logs"),
            ("Local Storage/settings.db", "profile"),
            ("preferences", "profile"),
            ("Settings/Settings.json", "profile"),
            ("Profiles/work/places.sqlite", "personal"),
            ("User Data/Default/Bookmarks", "personal"),
            ("cache/key.pfx", "personal"),
            ("Saves/Cache/archive.bin", "personal"),
            ("Projects/Settings.json", "personal"),
            ("Documents/untitled.bin", "personal"),
        ] {
            assert_eq!(
                classify(Path::new(path), "Локальные данные"),
                expected,
                "{path}"
            );
        }
        assert_eq!(classify(Path::new("x.bin"), "Сохранения игр"), "personal");
        assert_eq!(classify(Path::new("app/icon.png"), "Установка"), "install");
    }
}
