// Evidence is deliberately separate from absence. We never infer that a whole
// profile can be deleted just because its name is missing from Programs.
use super::{now, ordinary, stamp, valid, AtomicBool, HashSet, Ordering, Outcome, Path, PathBuf};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use walkdir::WalkDir;

const UNLINKED: &str = "Старые служебные файлы. Связь с EXE или процессом не найдена";
const AGE: u64 = 30 * 86400_000_000_000;
fn key(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}
fn fingerprint(name: &str) -> String {
    Sha256::digest(key(name).as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn history() -> Option<PathBuf> {
    Some(
        dirs::data_local_dir()?
            .join("CleanMyWindows")
            .join("observed-products.json"),
    )
}
fn read_history() -> HashSet<String> {
    history()
        .filter(|p| valid(p) && fs::metadata(p).is_ok_and(|m| m.len() < 2_000_000))
        .and_then(|p| fs::read(p).ok())
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or_default()
}
pub fn remember(apps: &[crate::removal::Product]) {
    let Some(path) = history() else { return };
    let Some(parent) = path.parent() else { return };
    if fs::create_dir_all(parent).is_err() || !valid(parent) {
        return;
    }
    let mut set = read_history();
    let before = set.len();
    for app in apps {
        if set.len() < 20000 {
            set.insert(fingerprint(&app.name));
        }
    }
    if before == set.len() {
        return;
    }
    let tmp = path.with_file_name(format!("{}.tmp", now()));
    if let Ok(mut file) = fs::File::create_new(&tmp) {
        if serde_json::to_writer(&mut file, &set).is_ok() && file.sync_all().is_ok() {
            drop(file);
            let _ = fs::rename(tmp, &path);
        }
    }
}
#[derive(Default)]
struct Evidence {
    active: HashSet<String>,
    previous: HashSet<String>,
    missing: HashSet<String>,
}
fn evidence(exes: &HashSet<String>) -> Result<Evidence, String> {
    let mut e = Evidence {
        previous: read_history(),
        ..Default::default()
    };
    for exe in exes {
        e.active.insert(key(exe.trim_end_matches(".exe")));
    }
    for p in crate::removal::inventory()? {
        e.active.insert(key(&p.name));
        e.active.insert(key(&p.publisher));
    }
    for t in crate::tasks::snapshot()?.1 {
        e.active
            .insert(key(t.name.to_lowercase().trim_end_matches(".exe")));
    }
    for a in crate::startup::list()? {
        e.active.insert(key(&a.name));
        e.active.insert(key(&a.location));
    }
    #[cfg(windows)]
    {
        use winreg::{HKCU, HKLM};
        for (root, branch) in [
            (&HKLM, r"SYSTEM\CurrentControlSet\Services"),
            (
                &HKCU,
                r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages",
            ),
            (
                &HKLM,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Appx\AppxAllUserStore\Applications",
            ),
            (
                &HKLM,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
            (
                &HKCU,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
            (
                &HKLM,
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
        ] {
            if let Ok(k) = root.open_subkey(branch) {
                for n in k.enum_keys().flatten() {
                    e.active.insert(key(&n));
                    if let Ok(sub) = k.open_subkey(&n) {
                        for field in ["ImagePath", "DisplayName", "InstallLocation", "DisplayIcon"]
                        {
                            if let Ok(v) = sub.get_value::<String, _>(field) {
                                e.active.insert(key(&v));
                            }
                        }
                    }
                }
            }
        }
        for hive in [&HKLM, &HKCU] {
            if let Ok(k) = hive.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\App Paths")
            {
                for name in k.enum_keys().flatten() {
                    if let Ok(file) = k
                        .open_subkey(&name)
                        .and_then(|s| s.get_value::<String, _>(""))
                    {
                        let path = Path::new(file.trim_matches('"'));
                        if path.is_absolute() && matches!(path.try_exists(), Ok(false)) {
                            e.missing
                                .insert(key(name.to_lowercase().trim_end_matches(".exe")));
                        } else {
                            e.active
                                .insert(key(name.to_lowercase().trim_end_matches(".exe")));
                        }
                    }
                }
            }
        }
    }
    Ok(e)
}
fn protected(name: &str) -> bool {
    let n = key(name);
    n.len() < 4
        || n.len() > 90
        || n.chars().all(|c| c.is_numeric())
        || [
            "windows",
            "microsoft",
            "system",
            "driver",
            "security",
            "defender",
            "intel",
            "amd",
            "nvidia",
            "realtek",
            "framework",
            "packages",
            "installer",
            "runtime",
            "common",
            "shared",
            "programdata",
            "onedrive",
            "dropbox",
            "icloud",
            "google",
            "mozilla",
            "edge",
            "webview",
            "explorer",
            "cleanmywindows",
            "appdata",
            "antivirus",
            "service",
            "svchost",
            "cache",
            "updater",
            "adobe",
            "apple",
            "python",
            "powershell",
            "dotnet",
            "office",
            "steam",
            "games",
            "autodesk",
            "redistributable",
        ]
        .iter()
        .any(|x| n.contains(x))
        || matches!(
            n.as_str(),
            "temp"
                | "logs"
                | "data"
                | "tools"
                | "user"
                | "users"
                | "programs"
                | "programfiles"
                | "default"
                | "public"
                | "config"
                | "local"
                | "roaming"
                | "crashdumps"
                | "downloads"
                | "desktop"
                | "documents"
                | "application"
                | "update"
                | "support"
                | "resources"
                | "storage"
                | "software"
        )
}
impl Evidence {
    fn blocked(&self, name: &str) -> bool {
        let n = key(name);
        protected(name)
            || self
                .active
                .iter()
                .any(|v| v.contains(&n) || (v.len() >= 4 && n.contains(v)))
    }
    fn reason(&self, name: &str, folder: &Path) -> Option<&'static str> {
        if self.blocked(name) {
            return None;
        }
        if self.previous.contains(&fingerprint(name)) {
            return Some("Раньше программа была в списке установленных");
        }
        if self.missing.contains(&key(name)) {
            return Some("Путь к EXE из App Paths больше не существует");
        }
        if folder.join(".dead").is_file() && folder.join("SquirrelSetup.log").is_file() {
            return Some("Осталась отметка удаления Squirrel");
        }
        // Allowlisted product-specific cache roots, never a generic vendor directory.
        if matches!(
            key(name).as_str(),
            "discord"
                | "slack"
                | "figma"
                | "spotify"
                | "notion"
                | "postman"
                | "obsidian"
                | "zoom"
                | "trello"
                | "viber"
                | "whatsapp"
                | "telegramdesktop"
                | "signal"
                | "evernote"
                | "skype"
        ) {
            return Some("Папка известного приложения, установка и EXE не найдены");
        }
        // Weak evidence: require a recognizable service directory and a
        // completely inactive profile. Do not treat arbitrary data as cache.
        [
            "Cache",
            "Code Cache",
            "GPUCache",
            "Logs",
            "CrashPad",
            "CrashDumps",
        ]
        .iter()
        .any(|dir| folder.join(dir).is_dir())
        .then_some(UNLINKED)
    }
}
#[derive(Serialize, Clone, Debug)]
pub struct Remnant {
    pub id: String,
    pub app: String,
    pub reason: String,
    pub path: PathBuf,
    pub size: u64,
    pub modified: u64,
    #[serde(skip)]
    base: PathBuf,
}
#[derive(Serialize, Default)]
pub struct Found {
    pub files: Vec<Remnant>,
    pub skipped: usize,
    pub limited: bool,
}
fn eligible(path: &Path, kind: &str) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match kind {
        "logs" => matches!(ext.as_str(), "log" | "old" | "etl"),
        "crashdumps" | "crashpad" => matches!(ext.as_str(), "dmp" | "mdmp"),
        "cache" | "code cache" | "gpucache" | "shadercache" | "cachestorage" | "dawncache" => {
            matches!(
                ext.as_str(),
                "" | "cache" | "tmp" | "bin" | "dat" | "log" | "old" | "index"
            )
        }
        _ => false,
    }
}
fn dump_owner(p: &Path) -> Option<&str> {
    let stem = p.file_stem()?.to_str()?;
    let (exe, pid) = stem.rsplit_once('.')?;
    if pid.is_empty()
        || !pid.bytes().all(|c| c.is_ascii_digit())
        || !exe.to_lowercase().ends_with(".exe")
    {
        return None;
    }
    Some(&exe[..exe.len() - 4])
}
fn collect(bases: &[PathBuf], e: &Evidence, stop: &AtomicBool) -> Result<Found, String> {
    let mut out = Found::default();
    let epoch = now();
    let mut seen = HashSet::new();
    for base in bases {
        if !valid(base) {
            out.skipped += 1;
            continue;
        }
        let Ok(dirs) = fs::read_dir(base) else {
            out.skipped += 1;
            continue;
        };
        for d in dirs.flatten() {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            let folder = d.path();
            if !d.file_type().is_ok_and(|t| t.is_dir()) || !valid(&folder) {
                continue;
            }
            let name = d.file_name().to_string_lossy().to_string();
            let is_dump = name.eq_ignore_ascii_case("CrashDumps");
            let reason = if is_dump {
                Some("Старый дамп сбоя, соответствующий EXE не найден")
            } else {
                e.reason(&name, &folder)
            };
            let Some(reason) = reason else { continue };
            let mut pending = vec![];
            let mut excluded = false;
            let weak = reason == UNLINKED;
            for entry in WalkDir::new(&folder)
                .follow_root_links(false)
                .follow_links(false)
            {
                if stop.load(Ordering::Relaxed) {
                    return Err("Проверка остановлена".into());
                }
                let Ok(f) = entry else {
                    out.skipped += 1;
                    excluded = true;
                    break;
                };
                let Ok(m) = f.metadata() else {
                    out.skipped += 1;
                    excluded = true;
                    break;
                };
                if !ordinary(&m) {
                    out.skipped += 1;
                    excluded = true;
                    break;
                }
                if weak && m.is_file() && stamp(&m).is_none_or(|t| epoch.saturating_sub(t) < AGE) {
                    excluded = true;
                    break;
                }
                if !m.is_file() {
                    continue;
                }
                let p = f.path();
                if p.extension().is_some_and(|s| {
                    [
                        "exe", "dll", "com", "sys", "msix", "bat", "cmd", "ps1", "jar", "msi",
                        "scr", "vbs", "py",
                    ]
                    .iter()
                    .any(|x| s.eq_ignore_ascii_case(x))
                }) {
                    excluded = true;
                    break;
                }
                let Some(t) = stamp(&m) else { continue };
                if m.len() == 0 || epoch.saturating_sub(t) < AGE || p.to_str().is_none() {
                    continue;
                }
                let (owner, kind) = if is_dump {
                    let Some(app) = dump_owner(p) else { continue };
                    if f.depth() != 1 || e.blocked(app) {
                        continue;
                    }
                    (app, "crashdumps".to_string())
                } else {
                    if f.depth() < 2 {
                        continue;
                    }
                    let Some(first) = p
                        .strip_prefix(&folder)
                        .ok()
                        .and_then(|s| s.iter().next())
                        .and_then(|s| s.to_str())
                    else {
                        continue;
                    };
                    (name.as_str(), first.to_lowercase())
                };
                if weak
                    && !p.extension().and_then(|v| v.to_str()).is_some_and(|ext| {
                        matches!(
                            ext.to_ascii_lowercase().as_str(),
                            "tmp" | "cache" | "log" | "dmp" | "mdmp" | "etl"
                        )
                    })
                {
                    continue;
                }
                if m.permissions().readonly()
                    || !eligible(p, &kind)
                    || !seen.insert(p.to_path_buf())
                {
                    continue;
                }
                if pending.len() + out.files.len() >= 20000 {
                    out.limited = true;
                    break;
                }
                pending.push(Remnant {
                    id: format!("{epoch}-{}", seen.len()),
                    app: owner.into(),
                    path: p.to_path_buf(),
                    base: base.clone(),
                    reason: reason.into(),
                    size: m.len(),
                    modified: t,
                });
            }
            if !excluded && !out.limited {
                out.files.extend(pending)
            }
            if out.limited {
                break;
            }
        }
    }
    out.files.sort_by_key(|r| std::cmp::Reverse(r.size));
    Ok(out)
}
pub fn scan(exes: &HashSet<String>, stop: &AtomicBool) -> Result<Found, String> {
    let mut bases: Vec<_> = [dirs::data_local_dir(), dirs::data_dir()]
        .into_iter()
        .flatten()
        .collect();
    if let Some(p) = dirs::data_local_dir().and_then(|p| p.parent().map(|v| v.join("LocalLow"))) {
        bases.push(p)
    }
    collect(&bases, &evidence(exes)?, stop)
}
pub fn delete(current: &mut Vec<Remnant>, ids: &HashSet<String>, fresh: Found) -> Outcome {
    let valid_files: HashSet<_> = fresh
        .files
        .iter()
        .map(|r| (&r.path, r.modified, r.size))
        .collect();
    let mut result = Outcome::default();
    current.retain(|r| {
        if !ids.contains(&r.id)
            || !valid_files.contains(&(&r.path, r.modified, r.size))
            || !r.path.starts_with(&r.base)
            || !valid(&r.path)
        {
            return true;
        }
        let Ok(m) = fs::symlink_metadata(&r.path) else {
            return true;
        };
        if !m.is_file()
            || m.len() != r.size
            || stamp(&m) != Some(r.modified)
            || crate::delete_file(&r.path).is_err()
        {
            return true;
        }
        result.success.push(r.id.clone());
        false
    });
    result.failed = ids.len() - result.success.len();
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    fn stale(p: &Path) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, "old").unwrap();
        fs::File::options()
            .write(true)
            .open(p)
            .unwrap()
            .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(40 * 86400))
            .unwrap()
    }
    #[test]
    fn no_evidence_no_deletion() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path().canonicalize().unwrap();
        for path in [
            "Personal/Cache/a.bin",
            "Microsoft/Cache/b.bin",
            "Figma/Cache/report.pdf",
            "Figma/Profiles/cookie.bin",
            "Slack/Logs/old.log",
            "Zoom/Cache/app.exe",
            "Zoom/Cache/a.bin",
            "CrashDumps/explorer.exe.4.dmp",
        ] {
            stale(&b.join(path))
        }
        fs::write(b.join("Figma/Cache/new.tmp"), "recent").unwrap();
        let mut e = Evidence::default();
        e.active.insert("slack".into());
        e.previous.insert(fingerprint("Microsoft"));
        assert!(collect(&[b], &e, &AtomicBool::new(false))
            .unwrap()
            .files
            .is_empty());
    }
    #[test]
    fn unlinked_junk_excludes_personal_data_recent_activity_and_live_apps() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path().canonicalize().unwrap();
        for path in [
            "GoneTool/Cache/old.tmp",
            "GoneTool/Logs/error.log",
            "GoneTool/Cache/db.dat",
            "GoneTool/Cache/file.xlsx",
            "GoneTool/record.log",
            "LiveTool/Cache/a.tmp",
            "NewTool/Logs/a.log",
            "PortableTool/Cache/a.cache",
            "PortableTool/bin/start.exe",
            "MyPictures/old.jpg",
        ] {
            stale(&b.join(path))
        }
        fs::write(b.join("NewTool/config"), "recent").unwrap();
        let mut e = Evidence::default();
        e.active.insert("livetool".into());
        let scan =
            |e: &Evidence| collect(std::slice::from_ref(&b), e, &AtomicBool::new(false)).unwrap();
        let mut out = scan(&e);
        assert_eq!(out.files.len(), 2);
        assert!(out
            .files
            .iter()
            .all(|f| f.reason == UNLINKED && f.app == "GoneTool"));
        let ids = out.files.iter().map(|f| f.id.clone()).collect();
        e.active.insert("gonetool".into());
        assert_eq!(delete(&mut out.files, &ids, scan(&e)).success.len(), 0);
    }
    #[test]
    fn rechecks_before_deleting() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path().canonicalize().unwrap();
        for path in [
            "OldProduct/Cache/a.bin",
            "OldProduct/Logs/out.log",
            "CrashDumps/Removed.exe.455.dmp",
            "LostTool/Cache/old.tmp",
        ] {
            stale(&b.join(path))
        }
        let mut e = Evidence::default();
        e.previous.insert(fingerprint("OldProduct"));
        e.missing.insert("losttool".into());
        let scan =
            |e: &Evidence| collect(std::slice::from_ref(&b), e, &AtomicBool::new(false)).unwrap();
        let mut out = scan(&e);
        assert_eq!(out.files.len(), 4);
        let ids = out.files.iter().map(|r| r.id.clone()).collect();
        e.active.insert("oldproduct".into());
        fs::write(b.join("LostTool/Cache/old.tmp"), "edited").unwrap();
        assert_eq!(delete(&mut out.files, &ids, scan(&e)).success.len(), 1);
        assert!(
            b.join("OldProduct/Cache/a.bin").exists() && b.join("LostTool/Cache/old.tmp").exists()
        );
    }
}
