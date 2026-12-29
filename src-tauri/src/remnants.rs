// Evidence is deliberately separate from absence. We never infer that a whole
// profile can be deleted just because its name is missing from Programs.
use super::{now, ordinary, stamp, valid, AtomicBool, HashSet, Ordering, Path, PathBuf};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use walkdir::WalkDir;
mod observed;
mod rules;
use rules::{candidate, private_dir, shared_dir};

const UNLINKED: &str = "Старые служебные файлы. Связь с EXE или процессом не найдена";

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
/// Forget only the local, fixed product-fingerprint file.
pub fn forget() -> Result<(), String> {
    let error = "Не удалось очистить историю приложений";
    let p = history().ok_or(error)?;
    if matches!(p.try_exists(), Ok(false)) {
        return Ok(());
    }
    if !valid(&p) || !p.is_file() {
        return Err(error.into());
    }
    fs::remove_file(p).map_err(|_| error.into())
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
            observed::observe(app, &mut set);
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
    publishers: HashSet<String>,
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
        e.publishers.insert(key(&p.publisher));
    }
    for t in crate::tasks::snapshot()?.1 {
        if !t.path.is_empty() {
            e.active.insert(key(&t.path));
        }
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
        protected(name) || self.linked(name) || self.publishers.contains(&key(name))
    }
    fn linked(&self, name: &str) -> bool {
        let n = key(name);
        self.active
            .iter()
            .any(|v| v.contains(&n) || (v.len() >= 4 && n.contains(v)))
    }
    fn reason(&self, name: &str, folder: &Path) -> Option<&'static str> {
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
        None
    }
}
#[derive(Serialize, Clone, Debug)]
pub struct Remnant {
    pub root: PathBuf,
    pub keep_root: bool,
    #[serde(skip)]
    scope: Scope,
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
    pub drives: Vec<PathBuf>,
    pub offline: Vec<PathBuf>,
    pub issues: Vec<String>,
    pub applications: usize,
    pub prior: Vec<observed::Prior>,
    pub files: Vec<Remnant>,
    pub excluded: Vec<Exclusion>,
    pub skipped: usize,
    pub limited: bool,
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
const ACTIVE: &str = "Найдена связь с приложением, EXE, процессом или службой";
const PROTECTED: &str = "Системная или общая папка";
const RECENT: &str = "В папке есть файлы моложе выбранного срока";
const PROGRAM: &str = "В папке остались исполняемые файлы";
const UNKNOWN: &str = "Нет подходящего кэша, журналов или дампов";
const UNSAFE: &str = "Не удалось безопасно проверить всё содержимое";
const PERSONAL: &str = "Сохранения, профили и настройки защищены";
const REGISTERED: &str = "Пакет зарегистрирован в Windows";
const UNVERIFIED: &str = "Не удалось проверить регистрацию пакета";
const PKG_CACHE: &str = "Кэш или временные данные незарегистрированного пакета";

#[derive(Serialize, Debug)]
pub struct Exclusion {
    pub proof: Option<String>,
    pub path: PathBuf,
    pub reason: &'static str,
}

impl Found {
    fn annotate(&mut self, catalog: crate::catalog::Catalog, exes: &HashSet<String>) {
        let names = exes
            .iter()
            .map(|name| (key(name.trim_end_matches(".exe")), name))
            .collect::<std::collections::HashMap<_, _>>();
        for row in &mut self.excluded {
            if row.reason != ACTIVE && row.reason != REGISTERED {
                continue;
            }
            let Some(name) = row.path.file_name().and_then(|v| v.to_str()) else {
                continue;
            };
            row.proof = catalog
                .owner(name)
                .map(|p| format!("{} {}", p.source, p.name))
                .or_else(|| names.get(&key(name)).map(|s| format!("EXE {s}")));
        }
        // An unavailable library is not evidence that its apps were removed.
        // Leave candidates read-only until the missing source is rechecked.
        if !catalog.offline.is_empty() {
            let roots = std::mem::take(&mut self.files)
                .into_iter()
                .map(|f| f.root)
                .collect::<HashSet<_>>();
            for root in roots {
                self.exclude(
                    &root,
                    "Установку нельзя исключить. Проверьте отключённые библиотеки.",
                )
            }
        }
        self.drives = catalog.drives;
        self.applications = catalog.apps.len();
        self.issues = catalog.issues;
        self.offline = catalog.offline;
    }

    pub fn protect(&mut self, rules: &crate::protection::Rules) {
        self.prior.retain(|p| {
            !rules.covers(Path::new(&p.path))
                && !rules.app_names().any(|name| key(name) == key(&p.app))
        });
        let mut removed = HashSet::new();
        self.files.retain_mut(|f| {
            if rules.covers(&f.path) || rules.app_names().any(|n| key(n) == key(&f.app)) {
                removed.insert(f.root.clone());
                false
            } else {
                if rules.intersects(&f.root) {
                    f.keep_root = true
                }
                true
            }
        });
        for path in removed {
            self.exclude(&path, crate::protection::LOCKED)
        }
    }
    fn exclude(&mut self, path: &Path, reason: &'static str) {
        if matches!(reason, UNSAFE | UNVERIFIED) {
            self.skipped += 1;
        }
        if self.excluded.len() < 5000 && path.to_str().is_some() {
            self.excluded.push(Exclusion {
                proof: None,
                path: path.into(),
                reason,
            })
        } else {
            self.skipped += 1;
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Scope {
    Profile,
    Publisher,
    Package,
    Dumps,
}

#[cfg(windows)]
pub(crate) fn registered(name: &str) -> Option<bool> {
    use windows_sys::Win32::{
        Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS},
        Storage::Packaging::Appx::GetPackagesByPackageFamily,
    };
    let name: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    let (mut count, mut length) = (0, 0);
    // Size query only. Failure cannot establish that the package is absent.
    let result = unsafe {
        GetPackagesByPackageFamily(
            name.as_ptr(),
            &mut count,
            std::ptr::null_mut(),
            &mut length,
            std::ptr::null_mut(),
        )
    };
    match result {
        ERROR_SUCCESS => Some(count > 0),
        ERROR_INSUFFICIENT_BUFFER => Some(true),
        _ => None,
    }
}
#[cfg(not(windows))]
fn registered(_: &str) -> Option<bool> {
    None
}

struct Scan<'a> {
    evidence: &'a Evidence,
    stop: &'a AtomicBool,
    epoch: u64,
    age: u64,
    out: Found,
    seen: HashSet<PathBuf>,
    package: fn(&str) -> Option<bool>,
}
impl Scan<'_> {
    fn cancelled(&self) -> Result<(), String> {
        if self.stop.load(Ordering::Relaxed) {
            Err("Проверка остановлена".into())
        } else {
            Ok(())
        }
    }

    fn enumerate(&mut self, base: &Path, root: &Path, parent: Option<Scope>) -> Result<(), String> {
        self.cancelled()?;
        if !valid(root) {
            self.out.exclude(root, UNSAFE);
            return Ok(());
        }
        let Ok(dirs) = fs::read_dir(root) else {
            self.out.exclude(root, UNSAFE);
            return Ok(());
        };
        for entry in dirs {
            self.cancelled()?;
            if self.out.limited {
                break;
            }
            let Ok(d) = entry else {
                self.out.skipped += 1;
                continue;
            };
            let path = d.path();
            let Ok(typ) = d.file_type() else {
                self.out.exclude(&path, UNSAFE);
                continue;
            };
            if !typ.is_dir() {
                continue;
            }
            let Ok(name) = d.file_name().into_string() else {
                self.out.skipped += 1;
                continue;
            };
            if !valid(&path) {
                self.out.exclude(&path, UNSAFE);
                continue;
            }
            if parent.is_none() && name.eq_ignore_ascii_case("Packages") {
                self.enumerate(base, &path, Some(Scope::Package))?;
                continue;
            }
            if private_dir(&name) {
                self.out.exclude(&path, PERSONAL);
                continue;
            }
            let n = key(&name);
            let publisher = parent.is_none()
                && (n.ends_with("studios")
                    || n.ends_with("studio")
                    || n.ends_with("games")
                    || self.evidence.publishers.contains(&n));
            if publisher && !protected(n.strip_suffix("games").unwrap_or(&n)) {
                // A studio can have a live title and a removed one side by side.
                // Keep direct publisher data isolated from each title.
                if self.evidence.blocked(&name) {
                    self.out.exclude(&path, ACTIVE);
                } else {
                    self.profile(base, &path, &name, UNLINKED, Scope::Publisher)?;
                }
                self.enumerate(base, &path, Some(Scope::Publisher))?;
                continue;
            }
            let scope = if parent == Some(Scope::Package) {
                Scope::Package
            } else if parent.is_none() && name.eq_ignore_ascii_case("CrashDumps") {
                Scope::Dumps
            } else {
                Scope::Profile
            };
            let owner = if parent == Some(Scope::Publisher) {
                if shared_dir(&n) {
                    continue;
                }
                format!("{} / {}", root.file_name().unwrap().to_string_lossy(), name)
            } else {
                name.clone()
            };
            let reason = match scope {
                Scope::Dumps => "Старый дамп сбоя, соответствующий EXE не найден",
                Scope::Package => {
                    let Some((product, publisher)) = name.rsplit_once('_') else {
                        self.out.exclude(&path, UNVERIFIED);
                        continue;
                    };
                    if publisher.len() != 13 || product.is_empty() {
                        self.out.exclude(&path, UNVERIFIED);
                        continue;
                    }
                    match (self.package)(&name) {
                        Some(true) => {
                            self.out.exclude(&path, REGISTERED);
                            continue;
                        }
                        None => {
                            self.out.exclude(&path, UNVERIFIED);
                            continue;
                        }
                        Some(false) => {}
                    }
                    let lower = product.to_ascii_lowercase();
                    let short = lower.strip_prefix("microsoft.").unwrap_or(&lower);
                    if protected(short) || short.starts_with("xbox") || short.starts_with("win32") {
                        self.out.exclude(&path, PROTECTED);
                        continue;
                    }
                    if self.evidence.linked(short) {
                        self.out.exclude(&path, ACTIVE);
                        continue;
                    }
                    PKG_CACHE
                }
                Scope::Profile | Scope::Publisher => {
                    if protected(&name) {
                        self.out.exclude(&path, PROTECTED);
                        continue;
                    }
                    if self.evidence.linked(&name) || self.evidence.publishers.contains(&n) {
                        self.out.exclude(&path, ACTIVE);
                        continue;
                    }
                    self.evidence.reason(&name, &path).unwrap_or(UNLINKED)
                }
            };
            self.profile(base, &path, &owner, reason, scope)?;
        }
        Ok(())
    }

    fn profile(
        &mut self,
        base: &Path,
        folder: &Path,
        owner: &str,
        reason: &'static str,
        scope: Scope,
    ) -> Result<(), String> {
        let mut pending = Vec::new();
        let mut skipped = None;
        let mut private = false;
        let mut keep_root = scope != Scope::Profile;
        let mut recent = false;
        let weak = matches!(reason, UNLINKED | PKG_CACHE);
        let mut walker = WalkDir::new(folder)
            .follow_root_links(false)
            .follow_links(false)
            .into_iter();
        while let Some(entry) = walker.next() {
            self.cancelled()?;
            let Ok(f) = entry else {
                skipped = Some(UNSAFE);
                break;
            };
            let Ok(m) = f.metadata() else {
                skipped = Some(UNSAFE);
                break;
            };
            if !ordinary(&m) {
                skipped = Some(UNSAFE);
                break;
            }
            let path = f.path();
            let Some(name) = f.file_name().to_str() else {
                skipped = Some(UNSAFE);
                break;
            };
            if m.is_dir() {
                if f.depth() == 0 {
                    continue;
                }
                if scope == Scope::Publisher && f.depth() == 1 && !shared_dir(&key(name)) {
                    walker.skip_current_dir();
                } else if private_dir(name) {
                    private = true;
                    self.out.exclude(path, PERSONAL);
                    walker.skip_current_dir();
                } else if scope == Scope::Package
                    && f.depth() == 1
                    && !matches!(
                        name.to_ascii_lowercase().as_str(),
                        "localcache" | "tempstate"
                    )
                {
                    walker.skip_current_dir();
                } else if scope == Scope::Profile
                    && f.depth() == 1
                    && !shared_dir(&key(name))
                    && !protected(name)
                    && self.evidence.linked(name)
                {
                    keep_root = true;
                    self.out.exclude(path, ACTIVE);
                    walker.skip_current_dir();
                }
                continue;
            }
            if !m.is_file() {
                continue;
            }
            if path.extension().is_some_and(|s| {
                [
                    "exe", "dll", "com", "sys", "msix", "bat", "cmd", "ps1", "jar", "msi", "scr",
                    "vbs", "py",
                ]
                .iter()
                .any(|ext| s.eq_ignore_ascii_case(ext))
            }) {
                skipped = Some(PROGRAM);
                break;
            }
            let Some(t) = stamp(&m) else {
                skipped = Some(UNSAFE);
                break;
            };
            if self.epoch.saturating_sub(t) < self.age {
                recent = true;
                if weak {
                    break;
                }
                continue;
            }
            if m.len() == 0 || m.permissions().readonly() {
                keep_root = true;
                continue;
            }
            let app = if scope == Scope::Dumps {
                let Some(app) = dump_owner(path) else {
                    continue;
                };
                if f.depth() != 1
                    || self.evidence.blocked(app)
                    || !path.extension().is_some_and(|ext| {
                        ext.eq_ignore_ascii_case("dmp") || ext.eq_ignore_ascii_case("mdmp")
                    })
                {
                    continue;
                }
                app
            } else {
                let relative = path.strip_prefix(folder).unwrap();
                if !candidate(relative, scope, weak) {
                    keep_root = true;
                    continue;
                }
                owner
            };
            if !self.seen.insert(path.to_path_buf()) {
                continue;
            }
            if pending.len() + self.out.files.len() >= 20000 {
                self.out.limited = true;
                break;
            }
            pending.push(Remnant {
                root: folder.into(),
                keep_root: false,
                scope,
                id: format!("{}-{}", self.epoch, self.seen.len()),
                app: app.into(),
                reason: reason.into(),
                path: path.into(),
                base: base.into(),
                size: m.len(),
                modified: t,
            });
        }
        if let Some(why) = skipped {
            self.out.exclude(folder, why)
        } else if recent && weak {
            self.out.exclude(folder, RECENT)
        } else if pending.is_empty() {
            if (scope == Scope::Publisher || private) && !recent {
                return Ok(());
            }
            self.out
                .exclude(folder, if recent { RECENT } else { UNKNOWN })
        } else if !self.out.limited {
            for f in &mut pending {
                f.keep_root = keep_root || recent || private;
            }
            self.out.files.extend(pending)
        }
        Ok(())
    }
}

fn collect_with(
    bases: &[PathBuf],
    e: &Evidence,
    stop: &AtomicBool,
    days: u8,
    package: fn(&str) -> Option<bool>,
) -> Result<Found, String> {
    if !matches!(days, 1 | 7 | 30 | 90) {
        return Err("Недопустимый срок поиска".into());
    }
    let mut scan = Scan {
        evidence: e,
        stop,
        epoch: now(),
        age: u64::from(days) * 86_400_000_000_000,
        out: Found::default(),
        seen: HashSet::new(),
        package,
    };
    for base in bases {
        scan.enumerate(base, base, None)?;
    }
    scan.out.files.sort_by_key(|r| std::cmp::Reverse(r.size));
    scan.out.excluded.sort_by_key(|r| {
        r.path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase()
    });
    Ok(scan.out)
}

#[cfg(test)]
fn collect(bases: &[PathBuf], e: &Evidence, stop: &AtomicBool) -> Result<Found, String> {
    collect_with(bases, e, stop, 30, registered)
}
pub fn scan(
    exes: &HashSet<String>,
    stop: &AtomicBool,
    days: u8,
    catalog: crate::catalog::Catalog,
) -> Result<Found, String> {
    let mut bases: Vec<_> = [dirs::data_local_dir(), dirs::data_dir()]
        .into_iter()
        .flatten()
        .collect();
    if let Some(p) = dirs::data_local_dir().and_then(|p| p.parent().map(|v| v.join("LocalLow"))) {
        bases.push(p)
    }
    let mut hints = evidence(exes)?;
    for item in &catalog.apps {
        hints.active.insert(key(&item.name));
        let folder = item
            .path
            .file_name()
            .and_then(|v| v.to_str())
            .unwrap_or_default();
        if folder.len() >= 4 {
            hints.active.insert(key(folder));
        }
        if item.state == "package" && !item.native_id.is_empty() {
            hints.active.insert(key(&item.native_id));
        }
    }
    let mut result = collect_with(&bases, &hints, stop, days, registered)?;
    observed::inspect(&mut result, &hints);
    result.annotate(catalog, exes);
    Ok(result)
}
#[derive(Serialize, Default)]
pub struct Deleted {
    pub success: Vec<String>,
    pub failed: usize,
    pub folders: usize,
}

// Only consider ancestors of files actually deleted. Never recurse, and never
// cross a shared directory, a package boundary or the original profile root.
fn empty_parents(file: &Remnant, keep_root: bool, parents: &mut HashSet<PathBuf>) {
    if file.scope == Scope::Dumps || file.root == file.base || !file.root.starts_with(&file.base) {
        return;
    }
    for path in file.path.ancestors().skip(1) {
        let Ok(rel) = path.strip_prefix(&file.root) else {
            break;
        };
        if path == file.root && (keep_root || file.scope != Scope::Profile) {
            break;
        }
        if file.scope == Scope::Package && rel.components().count() <= 1 {
            break;
        }
        parents.insert(path.to_path_buf());
    }
}

pub fn delete(current: &mut Vec<Remnant>, ids: &HashSet<String>, fresh: Found) -> Deleted {
    let valid_files: std::collections::HashMap<_, _> =
        fresh.files.iter().map(|r| (&r.path, r)).collect();
    let mut result = Deleted::default();
    let mut parents = HashSet::new();
    current.retain(|r| {
        let Some(fresh) = valid_files.get(&r.path) else {
            return true;
        };
        if !ids.contains(&r.id)
            || fresh.modified != r.modified
            || fresh.size != r.size
            || fresh.root != r.root
            || fresh.scope != r.scope
            || !r.path.starts_with(&r.base)
            || !valid(&r.path)
        {
            return true;
        }
        let Ok(m) = fs::symlink_metadata(&r.path) else {
            return true;
        };
        if !m.is_file()
            || m.permissions().readonly()
            || m.len() != r.size
            || stamp(&m) != Some(r.modified)
            || crate::delete_file(&r.path).is_err()
        {
            return true;
        }
        empty_parents(r, r.keep_root || fresh.keep_root, &mut parents);
        result.success.push(r.id.clone());
        false
    });
    let mut dirs = parents.into_iter().collect::<Vec<_>>();
    dirs.sort_by_cached_key(|p| std::cmp::Reverse(p.components().count()));
    for path in dirs {
        if valid(&path)
            && fs::symlink_metadata(&path).is_ok_and(|m| m.is_dir() && !m.permissions().readonly())
            && fs::remove_dir(&path).is_ok()
        {
            result.folders += 1;
        }
    }
    result.failed = ids.len() - result.success.len();
    result
}
#[cfg(test)]
mod tests;
