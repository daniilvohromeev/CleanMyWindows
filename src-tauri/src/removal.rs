// The webview receives opaque identifiers. Paths and uninstall commands come
// exclusively from the native inventory and the snapshot taken before approval.
use super::{now, ordinary, stamp, valid};
use serde::Serialize;
#[cfg(any(test, windows))]
use std::fs;
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};
use walkdir::WalkDir;
mod quiet;
mod receipt;
pub(crate) fn file_identity(path: &Path) -> Option<(u64, u64)> {
    receipt::identity(path)
}

#[cfg(all(test, windows))]
mod msi_test;
#[cfg(windows)]
mod platform;
#[cfg(not(windows))]
mod platform {
    use super::*;
    pub fn inventory() -> Result<Vec<Product>, String> {
        Ok(vec![])
    }
    pub(super) type Binding = ();
    pub fn registry(
        _: &Product,
        _: &[Product],
        _: &mut Vec<Trace>,
        _: &mut usize,
        _: &mut Vec<Withheld>,
    ) {
    }
    pub fn removed(_: &Product) -> Result<bool, String> {
        Ok(false)
    }
    pub fn state(_: &Binding) -> Option<&'static str> {
        None
    }
    pub fn orphaned_approval(_: &Binding) -> bool {
        false
    }
    pub fn unlink(_: &Binding) -> bool {
        false
    }
}
pub use platform::inventory;

#[derive(Clone, Debug, Serialize, Default, PartialEq)]
pub struct Product {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub size: u64,
    pub block: String,
    #[serde(skip)]
    start: PathBuf,
    #[serde(skip)]
    install: PathBuf,
    #[serde(skip)]
    command: String,
    #[serde(skip)]
    quiet: String,
    #[serde(skip)]
    bundle: PathBuf,
    #[serde(skip)]
    msi: Option<String>,
    #[serde(skip)]
    package: Option<(String, PathBuf)>,
    #[serde(skip)]
    location: String,
    #[serde(skip)]
    user: bool,
}

/// Match by registered executable or unique installation directory. Names,
/// publisher strings, common roots and ambiguous matches are not evidence.
pub fn product_for<'a>(exe: &Path, products: &'a [Product]) -> Option<&'a Product> {
    if !crate::protection::local_path(exe) {
        return None;
    }
    let path = PathBuf::from(exe.to_str()?.to_lowercase());
    let mut matched = None;
    let mut score = 0;
    for app in products {
        let rank = if !app.start.as_os_str().is_empty()
            && path == Path::new(&app.start.to_string_lossy().to_lowercase())
        {
            usize::MAX
        } else {
            if !crate::protection::local_path(&app.install) {
                continue;
            }
            let root = PathBuf::from(app.install.to_string_lossy().to_lowercase());
            if !path.starts_with(&root) || root.components().count() < 4 {
                continue;
            }
            let name = root.file_name()?.to_str()?;
            if [
                "windows",
                "users",
                "program files",
                "program files (x86)",
                "common files",
                "appdata",
                "local",
                "roaming",
                "programs",
                "programdata",
                "temp",
                "desktop",
                "downloads",
            ]
            .contains(&name)
            {
                continue;
            }
            root.components().count()
        };
        if rank > score {
            matched = Some(app);
            score = rank
        } else if rank == score {
            matched = None
        }
    }
    matched
}
#[test]
fn product_match_requires_unique_absolute_path() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("Programs").join("Sample");
    let file = folder.join("Run.exe");
    let p = Product {
        name: "App".into(),
        install: folder,
        ..Default::default()
    };
    assert_eq!(product_for(&file, std::slice::from_ref(&p)), Some(&p));
    assert_eq!(
        product_for(
            &dir.path().join("Programs").join("Sample2").join("Run.exe"),
            std::slice::from_ref(&p)
        ),
        None
    );
    let list = [p.clone(), p.clone()];
    assert_eq!(product_for(&file, &list), None);
    assert_eq!(product_for(Path::new("Run.exe"), &list), None);
    let exact = Product {
        start: file.clone(),
        name: "Exact".into(),
        ..Default::default()
    };
    assert_eq!(product_for(&file, &[p, exact]).unwrap().name, "Exact");
}
#[derive(Clone, Debug)]
struct Entry {
    path: PathBuf,
    modified: u64,
    identity: Option<(u64, u64)>,
    size: u64,
    dir: bool,
}
#[derive(Clone, Debug)]
struct Trace {
    kind: String,
    path: PathBuf,
    entries: Vec<Entry>,
    registry: Option<platform::Binding>,
    details: Vec<String>,
}
#[derive(Serialize)]
pub struct Group {
    parts: Vec<receipt::Part>,
    id: String,
    kind: String,
    path: PathBuf,
    size: u64,
    count: usize,
    details: Vec<String>,
}
// This explanation has no action ID. It never enters the native list of
// targets accepted by the uninstaller, even for an all-groups selection.
#[derive(Clone, Serialize)]
struct Withheld {
    reason: &'static str,
    path: PathBuf,
    target: String,
}
impl Withheld {
    fn new(reason: &'static str, path: impl Into<PathBuf>) -> Self {
        Self {
            reason,
            path: path.into(),
            target: String::new(),
        }
    }
}
#[derive(Serialize)]
pub struct Preview {
    method: Option<&'static str>,
    machine: bool,
    withheld: Vec<Withheld>,
    token: String,
    groups: Vec<Group>,
    skipped: usize,
}
#[derive(Serialize, Default)]
pub struct ResultInfo {
    lines: Vec<receipt::ResultLine>,
    pub pending: bool,
    pub restart: bool,
    removed: usize,
    remaining: Vec<String>,
    skipped: usize,
}
pub struct Plan {
    withheld: Vec<Withheld>,
    pub token: String,
    app: Product,
    traces: Vec<Trace>,
    skipped: usize,
    started: bool,
    method: Option<quiet::Method>,
    restart: bool,
    approved: HashSet<String>,
}

const LIMIT: usize = 50000;
fn safe_name(s: &str) -> bool {
    let v = s.to_lowercase();
    s.chars().count() >= 3
        && s.len() <= 150
        && s.trim() == s
        && !s.starts_with('.')
        && !s.ends_with('.')
        && !s
            .chars()
            .any(|c| c.is_control() || "<>:/\\|?*\"%".contains(c))
        && !matches!(
            v.as_str(),
            "windows"
                | "microsoft"
                | "windows nt"
                | "windowsapps"
                | "windows kits"
                | "windows defender"
                | "windows security"
                | "microsoft shared"
                | "microsoft office"
                | "office"
                | "directx"
                | "explorer"
                | "registeredapplications"
                | "app paths"
                | "programdata"
                | "steamapps"
                | "saved games"
                | "my games"
                | "games"
                | "google"
                | "adobe"
                | "apple"
                | "mozilla"
                | "software"
                | "programs"
                | "program files"
                | "program files (x86)"
                | "users"
                | "shared"
                | "common files"
                | "common"
                | "system"
                | "system32"
                | "local"
                | "locallow"
                | "roaming"
                | "packages"
                | "package cache"
                | "temp"
                | "cache"
                | "data"
                | "appdata"
                | "application data"
                | "start menu"
                | "startup"
                | "documents"
                | "desktop"
                | "downloads"
                | "music"
                | "pictures"
                | "videos"
                | "public"
                | "default"
                | "application"
                | "applications"
                | "installer"
                | "classes"
                | "currentversion"
                | "policies"
                | "environment"
                | "wow6432node"
                | "clients"
                | "tools"
                | "logs"
                | "fonts"
                | "tempstate"
                | "cleanmywindows.vault"
        )
}
fn eq(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}
fn publisher(p: &Product) -> Option<&str> {
    let s = p.publisher.trim().trim_end_matches([',', '.']);
    let s = [" Corporation", " Inc", " LLC", " Ltd", " GmbH"]
        .iter()
        .find_map(|x| s.strip_suffix(x))
        .unwrap_or(s)
        .trim_end_matches(',');
    (s.len() >= 3
        && s.chars().all(|c| c.is_alphanumeric() || " -_.".contains(c))
        && !s.starts_with('.')
        && !s.ends_with('.')
        && !eq(s, &p.name))
    .then_some(s)
}
fn names(app: &Product) -> Vec<String> {
    let mut n = app.name.as_str();
    for suffix in [
        " (x64)",
        " (x86)",
        " (64-bit)",
        " (32-bit)",
        " (User)",
        " (Machine)",
    ] {
        if let Some(short) = n.strip_suffix(suffix) {
            n = short;
            break;
        }
    }
    if app.publisher == "Mozilla"
        && (n.starts_with("Mozilla Firefox (x64 ") || n.starts_with("Mozilla Firefox (x86 "))
        && n.ends_with(')')
    {
        n = "Mozilla Firefox";
    }
    let mut names = vec![n.to_string()];
    if let Some(v) = publisher(app) {
        if let Some(t) = n.strip_prefix(&format!("{v} ")) {
            if safe_name(t) {
                names.push(t.to_string())
            }
        }
    }
    names.retain(|s| safe_name(s));
    if eq(n, "Microsoft Visual Studio Code") || eq(n, "Visual Studio Code") {
        names.push("Microsoft VS Code".into());
    }

    names
}
pub(crate) fn roots_for(app: &Product) -> Vec<(String, PathBuf)> {
    let mut bases = vec![];
    if let Some(local) = dirs::data_local_dir() {
        bases.push(("Установка", local.join("Programs")));
        bases.push(("Локальные данные", local.clone()));
        bases.push(("Кэш", local.join("Temp")));
        if let Some(x) = local.parent() {
            bases.push(("Данные LocalLow", x.join("LocalLow")))
        }
    }
    if let Some(p) = dirs::data_dir() {
        bases.push(("Настройки и профиль", p.clone()));
        bases.push((
            "Меню «Пуск»",
            p.join("Microsoft/Windows/Start Menu/Programs"),
        ))
    }
    if let Some(home) = dirs::home_dir() {
        bases.push(("Сохранения игр", home.join("Saved Games")));
    }
    if let Some(docs) = dirs::document_dir() {
        bases.push(("Сохранения игр", docs.join("My Games")));
    }
    for env in ["ProgramFiles", "ProgramFiles(x86)", "ProgramData"] {
        if let Some(base) = std::env::var_os(env).map(PathBuf::from) {
            if env == "ProgramData" {
                bases.push((
                    "Меню «Пуск»",
                    base.join("Microsoft/Windows/Start Menu/Programs"),
                ))
            }
            bases.push((
                if env == "ProgramData" {
                    "Данные программы"
                } else {
                    "Установка"
                },
                base,
            ))
        }
    }
    let mut out = vec![];
    let mut seen = HashSet::new();
    // A vendor-supplied install folder is never sufficient on its own.
    // Require a private product name and a known installation parent.
    if app.install.is_absolute()
        && app
            .install
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(safe_name)
    {
        let leaf = app.install.file_name().unwrap().to_string_lossy();
        let normalized = |s: &str| {
            s.chars()
                .filter(|c| c.is_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect::<String>()
        };
        let permitted = bases.iter().any(|(kind, base)| {
            *kind == "Установка" && app.install.starts_with(base) && app.install != *base
        });
        if permitted
            && names(app)
                .iter()
                .any(|n| normalized(n) == normalized(&leaf))
            && !app
                .install
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            out.push(("Установка".to_string(), app.install.clone()));
            seen.insert(app.install.to_string_lossy().to_lowercase());
        }
    }
    for (kind, base) in bases {
        if !base.is_absolute() || base.parent().is_none() {
            continue;
        }
        for (i, n) in names(app).iter().enumerate() {
            let mut candidates = vec![];
            if i == 0 || (n == "Microsoft VS Code" && kind == "Установка") {
                candidates.push(base.join(n))
            }
            if let Some(v) = publisher(app) {
                candidates.push(base.join(v).join(n))
            }
            if kind == "Настройки и профиль"
                && n == "Microsoft VS Code"
                && app.publisher.starts_with("Microsoft")
            {
                candidates.push(base.join("Code"));
            }
            if kind == "Настройки и профиль"
                && eq(n, "Mozilla Firefox")
                && app.publisher.starts_with("Mozilla")
            {
                candidates.push(base.join("Mozilla/Firefox"));
            }
            for path in candidates {
                if seen.insert(path.to_string_lossy().to_lowercase()) {
                    out.push((kind.to_string(), path))
                }
            }
        }
    }
    out
}
pub(crate) fn shared(path: &Path, app: &Product, others: &[Product]) -> bool {
    let p = PathBuf::from(path.to_string_lossy().to_lowercase());
    others.iter().any(|other| {
        let install = PathBuf::from(other.install.to_string_lossy().to_lowercase());
        other.id != app.id
            && (eq(&other.name, &app.name)
                || (!install.as_os_str().is_empty()
                    && (p.starts_with(&install) || install.starts_with(&p)))
                || names(other)
                    .iter()
                    .any(|s| names(app).iter().any(|v| eq(s, v)))
                || path.file_name().and_then(|v| v.to_str()).is_some_and(|s| {
                    eq(s, &other.publisher) || publisher(other).is_some_and(|v| eq(s, v))
                }))
    })
}
fn snapshot(kind: String, path: PathBuf, left: &mut usize, skipped: &mut usize) -> Option<Trace> {
    if !valid(&path) || !path.is_dir() {
        *skipped += 1;
        return None;
    }
    let mut entries = vec![];
    for result in WalkDir::new(&path)
        .contents_first(true)
        .follow_root_links(false)
        .follow_links(false)
    {
        if *left == 0 {
            *skipped += 1;
            return None;
        }
        let Ok(e) = result else {
            *skipped += 1;
            continue;
        };
        let Ok(meta) = e.metadata() else {
            *skipped += 1;
            continue;
        };
        if !ordinary(&meta) || (!meta.is_file() && !meta.is_dir()) || e.path().to_str().is_none() {
            *skipped += 1;
            continue;
        }
        let Some(modified) = stamp(&meta) else {
            *skipped += 1;
            continue;
        };
        *left -= 1;
        let identity = receipt::identity(e.path());
        if identity.is_none() {
            *skipped += 1;
            continue;
        }
        entries.push(Entry {
            identity,
            path: e.into_path(),
            modified,
            dir: meta.is_dir(),
            size: if meta.is_file() { meta.len() } else { 0 },
        })
    }
    if entries.is_empty() {
        return None;
    }
    Some(Trace {
        kind,
        path,
        entries,
        registry: None,
        details: vec![],
    })
}

fn crash_name(name: &str, exe: &str) -> bool {
    let name = name.to_lowercase();
    let exe = exe.to_lowercase();
    name.strip_prefix(&exe)
        .and_then(|v| v.strip_prefix('.'))
        .and_then(|v| v.strip_suffix(".dmp"))
        .is_some_and(|id| {
            !id.is_empty()
                && id.bytes().all(|c| c.is_ascii_digit())
                && id.parse::<u32>().is_ok_and(|pid| pid > 0)
        })
}
/// Match only product-named, unique registered images and WER's exact
/// image/PID filename. The shared CrashDumps directory is never a target.
fn crashes(
    app: &Product,
    others: &[Product],
    left: &mut usize,
    skipped: &mut usize,
) -> Option<Trace> {
    let exe = app.start.file_name()?.to_str()?;
    let stem = app.start.file_stem()?.to_str()?;
    if !exe.to_ascii_lowercase().ends_with(".exe")
        || stem.len() < 5
        || !safe_name(stem)
        || !names(app).iter().any(|n| eq(n, stem))
        || !crate::protection::local_path(&app.start)
        || others.iter().any(|p| {
            p.id != app.id
                && p.start
                    .file_name()
                    .is_some_and(|name| name.eq_ignore_ascii_case(exe))
        })
        || !roots_for(app).iter().any(|(kind, base)| {
            matches!(kind.as_str(), "Локальные данные" | "Установка") && app.start.starts_with(base)
        })
        || (others.iter().any(|p| p.id == app.id) && (!valid(&app.start) || !app.start.is_file()))
    {
        return None;
    }
    let path = dirs::data_local_dir()?.join("CrashDumps");
    if !valid(&path) {
        return None;
    }
    let mut entries = vec![];
    for item in std::fs::read_dir(&path).ok()?.flatten() {
        if !item
            .file_name()
            .to_str()
            .is_some_and(|name| crash_name(name, exe))
        {
            continue;
        }
        if *left == 0 {
            *skipped += 1;
            break;
        }
        let file = item.path();
        let Some((meta, key, modified)) = item
            .metadata()
            .ok()
            .and_then(|m| Some((m.clone(), file_identity(&file)?, stamp(&m)?)))
        else {
            *skipped += 1;
            continue;
        };
        if !meta.is_file()
            || !ordinary(&meta)
            || !valid(&file)
            || crate::volumes::allocated(&file) == Some(0)
        {
            *skipped += 1;
            continue;
        }
        *left -= 1;
        entries.push(Entry {
            path: file,
            modified,
            identity: Some(key),
            size: meta.len(),
            dir: false,
        });
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    (!entries.is_empty()).then_some(Trace {
        kind: "Дампы программы".into(),
        path,
        entries,
        registry: None,
        details: vec![],
    })
}
fn discover(app: &Product, others: &[Product]) -> (Vec<Trace>, usize, Vec<Withheld>) {
    let mut withheld = Vec::new();
    let mut skipped = 0;
    let mut left = LIMIT;
    let mut traces = Vec::new();
    if !safe_name(&app.name)
        || others
            .iter()
            .any(|other| other.id != app.id && eq(&other.name, &app.name))
    {
        return (
            traces,
            1,
            vec![Withheld::new("ambiguous", app.name.clone())],
        );
    }
    // Never use a product's own directory as a shared vendor container.
    for (kind, path) in roots_for(app) {
        if !path.try_exists().unwrap_or(true) {
            continue;
        }
        if shared(&path, app, others) {
            skipped += 1;
            withheld.push(Withheld::new("shared", path));
            continue;
        }
        let before = skipped;
        if let Some(trace) = snapshot(kind, path.clone(), &mut left, &mut skipped) {
            traces.push(trace)
        }
        if before != skipped {
            withheld.push(Withheld::new(
                if left == 0 { "partial" } else { "inaccessible" },
                path,
            ));
        }
    }
    if !others
        .iter()
        .any(|p| p.id != app.id && names(p).iter().any(|n| names(app).iter().any(|v| eq(v, n))))
    {
        if let Some(trace) = crashes(app, others, &mut left, &mut skipped) {
            traces.push(trace);
        }
        let before = skipped;
        let known = withheld.len();
        platform::registry(app, others, &mut traces, &mut skipped, &mut withheld);
        if skipped - before > withheld.len() - known {
            withheld.push(Withheld::new("registry", app.name.clone()));
        }
    } else {
        skipped += 1;
        withheld.push(Withheld::new("ambiguous", app.name.clone()));
    }
    withheld.truncate(300);
    (traces, skipped, withheld)
}
fn family_folder(family: &str, local: &Path) -> Option<PathBuf> {
    let (name, suffix) = family.rsplit_once('_')?;
    if suffix.len() != 13
        || !suffix.bytes().all(|b| b.is_ascii_alphanumeric())
        || name.len() < 3
        || name.len() > 50
        || name.starts_with('.')
        || name.ends_with('.')
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
    {
        return None;
    }
    Some(local.join("Packages").join(family))
}
fn package_files(root: &Path) -> (Vec<Trace>, usize) {
    let mut skipped = 0;
    let mut left = LIMIT;
    let trace = if matches!(root.try_exists(), Ok(false)) {
        None
    } else {
        snapshot(
            "Данные пакета".into(),
            root.to_owned(),
            &mut left,
            &mut skipped,
        )
    };
    (trace.into_iter().collect(), skipped)
}
pub fn prepare_package(id: &str, version: &str) -> Result<Plan, String> {
    let item = crate::software::package(id, version)?;
    let dir = family_folder(id, &dirs::data_local_dir().ok_or("Профиль недоступен")?)
        .ok_or("Пакет недоступен")?;
    let (traces, skipped) = package_files(&dir);
    let withheld = if skipped > 0 {
        vec![Withheld::new("partial", dir.clone())]
    } else {
        vec![]
    };
    Ok(Plan {
        token: now().to_string(),
        app: Product {
            id: id.to_owned(),
            name: item.name,
            publisher: item.publisher,
            version: item.version,
            install: item.path,
            package: Some((item.full_name, dir)),
            user: true,
            ..Default::default()
        },
        method: None,
        restart: false,
        started: false,
        traces,
        approved: HashSet::new(),
        skipped,
        withheld,
    })
}

pub fn prepare(id: &str) -> Result<Plan, String> {
    let apps = inventory()?;
    let app = apps
        .iter()
        .find(|p| p.id == id)
        .ok_or("Программа не найдена. Обновите список.")?
        .clone();
    if !app.block.is_empty() {
        return Err("Системный компонент защищён".into());
    }
    let (traces, skipped, withheld) = discover(&app, &apps);
    Ok(Plan {
        withheld,
        token: now().to_string(),
        method: quiet::resolve(&app),
        restart: false,
        app,
        traces,
        skipped,
        started: false,
        approved: HashSet::new(),
    })
}
impl Trace {
    fn group(&self, index: usize) -> Group {
        let mut details = self.details.clone();
        details.extend(self.entries.iter().filter(|x| !x.dir).map(|e| {
            e.path
                .strip_prefix(&self.path)
                .unwrap_or(&e.path)
                .to_string_lossy()
                .into_owned()
        }));
        Group {
            parts: self
                .entries
                .iter()
                .enumerate()
                .filter(|(_, e)| !e.dir)
                .map(|(j, e)| e.part(index, j, self))
                .collect(),
            id: index.to_string(),
            kind: self.kind.clone(),
            path: self.path.clone(),
            count: details.len(),
            details,
            size: self.entries.iter().map(|x| x.size).sum(),
        }
    }
}
impl Product {
    pub(crate) fn icon_target(&self) -> Option<&Path> {
        if self.install.as_os_str().is_empty()
            || self.start.parent() != Some(&self.install)
            || !crate::protection::local_path(&self.start)
            || !self
                .start
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
            || !valid(&self.start)
            || !self.start.is_file()
        {
            return None;
        }
        Some(&self.start)
    }
    pub fn launch_target(&self) -> Option<&Path> {
        let stem = self.icon_target()?.file_stem()?.to_str()?;
        let key = |s: &str| {
            s.chars()
                .filter(|c| c.is_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect::<String>()
        };
        if !safe_name(stem) || !names(self).iter().any(|n| key(n) == key(stem)) {
            return None;
        }
        Some(&self.start)
    }
    pub(crate) fn registered_folder(&self) -> PathBuf {
        if crate::protection::local_path(&self.install) {
            self.install.clone()
        } else {
            PathBuf::new()
        }
    }
    pub(crate) fn record_name(&self) -> &str {
        &self.location
    }
    pub fn exclusion(&self, session: bool) -> crate::protection::Rule {
        let mut paths: Vec<_> = roots_for(self).into_iter().map(|(_, p)| p).collect();
        if self.install.is_absolute() && self.install.parent().is_some() {
            paths.push(self.install.clone())
        }
        crate::protection::Rule::app(&self.id, &self.name, paths, session)
    }
}
impl Plan {
    pub fn paths(&self) -> impl Iterator<Item = &Path> {
        self.traces.iter().map(|t| t.path.as_path())
    }
    pub fn check(&self, rules: &crate::protection::Rules) -> Result<(), String> {
        if rules.product(&self.app.id, &self.app.name)
            || self
                .app
                .package
                .as_ref()
                .is_some_and(|(_, path)| rules.intersects(path))
            || (self.app.install.is_absolute() && rules.intersects(&self.app.install))
            || self
                .traces
                .iter()
                .any(|t| t.path.is_absolute() && rules.intersects(&t.path))
        {
            return Err(crate::protection::LOCKED.into());
        }
        Ok(())
    }
    pub fn preview(&self) -> Preview {
        Preview {
            method: self
                .app
                .package
                .as_ref()
                .map(|_| "MSIX")
                .or_else(|| self.method.as_ref().map(|m| m.name)),
            machine: self.method.as_ref().is_some_and(|m| m.machine),
            withheld: self.withheld.clone(),
            token: self.token.clone(),
            skipped: self.skipped,
            groups: self
                .traces
                .iter()
                .enumerate()
                .map(|(i, t)| t.group(i))
                .collect(),
        }
    }
    pub fn execute(&mut self, ids: HashSet<String>, verify: bool) -> Result<ResultInfo, String> {
        if !verify {
            if self.started || !self.valid_selection(&ids) {
                return Err("Обновите список связанных данных".into());
            }
            if let Some((full, root)) = &self.app.package {
                // Windows removes package data as a unit. A partial selection
                // would promise preservation the package manager cannot offer.
                if ids.len() != self.traces.len()
                    || !(0..self.traces.len()).all(|i| ids.contains(&i.to_string()))
                {
                    return Err("Обновите список связанных данных".into());
                }
                crate::software::remove_package(
                    &self.app.id,
                    &self.app.version,
                    full,
                    &self.app.install,
                )?;
                self.started = true;
                self.approved = ids;
                let (current, skipped) = package_files(root);
                let mut result = self.reconcile(&current, &[]);
                let (left, missed) = package_files(root);
                result.remaining = left.iter().map(|t| t.path.display().to_string()).collect();
                result.skipped = self.skipped.max(skipped).max(missed);
                return Ok(result);
            }
            let before = inventory()?;
            if !before.contains(&self.app) {
                return Err("Запись приложения изменилась. Обновите список.".into());
            }
            let method = self.method.as_ref().ok_or(quiet::UNSUPPORTED)?;
            self.approved = ids;
            self.restart = quiet::launch(&self.app, method)?;
            self.started = true;
            // A bootstrapper can exit before the child removes its registration.
            if !self.restart {
                for _ in 0..40 {
                    if platform::removed(&self.app)? {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(250));
                }
            }
        } else if !self.started {
            return Err("Сначала запустите удаление программы".into());
        }
        if !platform::removed(&self.app)? {
            return Ok(ResultInfo {
                pending: true,
                restart: self.restart,
                ..Default::default()
            });
        }
        let current = inventory()?;
        if current
            .iter()
            .any(|p| p.id == self.app.id || eq(&p.name, &self.app.name))
        {
            return Err("Программа по-прежнему установлена. Данные не удалены.".into());
        }
        let (fresh, skipped, _) = discover(&self.app, &current);
        Ok(self.finish(fresh, &current, skipped))
    }
    fn finish(&self, fresh: Vec<Trace>, current: &[Product], skipped: usize) -> ResultInfo {
        let mut result = self.reconcile(&fresh, current);
        let (left, missed, _) = discover(&self.app, current);
        result.remaining = left.iter().map(|t| t.path.display().to_string()).collect();
        result.restart = self.restart;
        result.skipped = self.skipped.max(skipped).max(missed);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn package_cleanup_never_targets_other_packages_or_a_shared_root() {
        let local = Path::new("local");
        let name = "Studio.Photo_abc1234567890";
        assert_eq!(
            family_folder(name, local).unwrap(),
            local.join("Packages").join(name)
        );
        for id in [
            "..",
            ".._abc1234567890",
            "bad/part_abc1234567890",
            r"bad\path_abc1234567890",
            "library",
            "Studio.Photo_short",
            "bad_abc123456789.",
        ] {
            assert!(family_folder(id, local).is_none());
        }
    }
    #[test]
    fn dump_matching_rejects_similar_names_arbitrary_files_and_zero_pids() {
        assert!(crash_name("example.exe.200.dmp", "Example.exe"));
        for other in [
            "OtherExample.exe.200.dmp",
            "Example.exe.dmp",
            "Example.exe.0.dmp",
            "Example.exe.foo.dmp",
            "Example.exe.3.dmp.bak",
        ] {
            assert!(!crash_name(other, "Example.exe"));
        }
    }
    #[test]
    fn rejects_generic_names_and_path_components() {
        for s in [
            "Microsoft",
            "Temp",
            "..",
            "App/Files",
            "..\\Folder",
            "C:stuff",
            "AppData",
            "Documents",
            "Windows",
            "a.",
        ] {
            assert!(!safe_name(s), "{s}")
        }
        assert!(safe_name("Visual Studio Code"));
        for system in [
            "Windows NT",
            "WindowsApps",
            "DirectX",
            "OFFICE",
            "RegisteredApplications",
            "My Games",
            "SteamApps",
        ] {
            assert!(!safe_name(system));
        }
        let app = Product {
            id: "first".into(),
            name: "Example".into(),
            ..Default::default()
        };
        let sibling = Product {
            id: "second".into(),
            name: "Example Studio".into(),
            publisher: "Example LLC".into(),
            ..Default::default()
        };
        assert!(shared(Path::new("programs/Example"), &app, &[sibling]));
    }
    #[test]
    fn publisher_only_matches_its_own_subfolder() {
        let app = Product {
            name: "Google Chrome (x64)".into(),
            publisher: "Google LLC".into(),
            ..Default::default()
        };
        assert_eq!(names(&app), ["Google Chrome", "Chrome"]);
        let found = roots_for(&app);
        assert!(found.iter().any(|(_, p)| p.ends_with("Google/Chrome")));
        assert!(!found.iter().any(|(_, p)| p.ends_with("Google")));
    }
    #[test]
    fn shared_roots_are_not_deletable() {
        let app = Product {
            name: "MyApp".into(),
            id: "a".into(),
            ..Default::default()
        };
        let other = Product {
            name: "Extension".into(),
            id: "b".into(),
            install: "Programs/MyApp/Plugin".into(),
            ..Default::default()
        };
        assert!(shared(Path::new("Programs/MyApp"), &app, &[other]));
    }
    #[test]
    fn preserves_modified_and_new_files_and_removes_only_snapshot() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().canonicalize().unwrap().join("SampleApp");
        fs::create_dir_all(path.join("Cache")).unwrap();
        fs::write(path.join("Cache/data"), "file").unwrap();
        fs::write(path.join("profile"), "old").unwrap();
        let mut left = 100;
        let mut skipped = 0;
        let trace = snapshot("Test".into(), path.clone(), &mut left, &mut skipped).unwrap();
        assert_eq!(trace.group(0).count, 2);
        fs::write(path.join("profile"), "modified").unwrap();
        fs::write(path.join("new"), "data").unwrap();
        let current = snapshot("Test".into(), path.clone(), &mut left, &mut skipped).unwrap();
        let p = Plan {
            withheld: vec![],
            app: Product::default(),
            token: "test".into(),
            traces: vec![trace],
            skipped,
            approved: HashSet::from(["0".into()]),
            method: None,
            restart: false,
            started: true,
        };
        let result = p.reconcile(&[current], &[]);
        assert_eq!(result.removed, 1);
        for state in ["cleaned", "new", "changed"] {
            assert!(result.lines.iter().any(|r| r.status == state));
        }
        assert!(
            !path.join("Cache").exists()
                && path.join("new").exists()
                && path.join("profile").exists()
        )
    }
    #[test]
    fn only_approved_groups_still_present_in_a_fresh_snapshot_are_cleaned() {
        let tmp = tempfile::tempdir().unwrap();
        let mut left = 200;
        let mut skipped = 0;
        let traces: Vec<_> = ["first", "second", "third"]
            .iter()
            .map(|n| {
                let p = tmp.path().canonicalize().unwrap().join(n);
                fs::create_dir(&p).unwrap();
                fs::write(p.join("x"), "hello").unwrap();
                snapshot("App".into(), p, &mut left, &mut skipped).unwrap()
            })
            .collect();
        let p = Plan {
            withheld: vec![],
            app: Product::default(),
            token: "x".into(),
            traces: traces.clone(),
            skipped: 0,
            approved: HashSet::from(["0".into(), "2".into()]),
            method: None,
            restart: false,
            started: true,
        };
        assert_eq!(p.finish(traces[..2].to_vec(), &[], 0).removed, 1);
        assert!(!traces[0].path.exists());
        assert!(traces[1].path.join("x").exists() && traces[2].path.join("x").exists())
    }
    #[test]
    fn file_level_authorization_is_bound_to_the_pre_uninstall_snapshot() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().canonicalize().unwrap().join("SampleApp");
        fs::create_dir_all(path.join("Cache")).unwrap();
        let a = path.join("Cache/A");
        let b = path.join("Cache/B");
        let c = path.join("Cache/C");
        for file in [&a, &b, &c] {
            fs::write(file, b"before").unwrap()
        }
        let mut left = 200;
        let mut skipped = 0;
        let old = snapshot("test".into(), path.clone(), &mut left, &mut skipped).unwrap();
        let index = old.entries.iter().position(|e| e.path == a).unwrap();
        let p = Plan {
            withheld: vec![],
            app: Product::default(),
            token: "test".into(),
            traces: vec![old],
            skipped,
            approved: HashSet::from([format!("0:{index}")]),
            method: None,
            restart: false,
            started: true,
        };
        assert!(p.valid_selection(&p.approved));
        assert!(!p.valid_selection(&HashSet::from(["0:500".into()])));
        fs::remove_file(&c).unwrap();
        let current = snapshot("test".into(), path.clone(), &mut left, &mut skipped).unwrap();
        let other = Product {
            id: "other".into(),
            name: "Other".into(),
            install: path.clone(),
            ..Default::default()
        };
        let safe = p.reconcile(std::slice::from_ref(&current), &[other]);
        assert!(safe.lines.iter().all(|l| l.status == "other") && a.exists());
        let result = p.reconcile(&[current], &[]);
        assert!(
            result
                .lines
                .iter()
                .any(|e| e.path == a && e.status == "cleaned")
                && !a.exists()
        );
        assert!(
            result
                .lines
                .iter()
                .any(|e| e.path == b && e.status == "kept")
                && b.exists()
        );
        assert!(result
            .lines
            .iter()
            .any(|e| e.path == c && e.status == "native"));
    }
    #[test]
    fn shared_or_unknown_links_are_only_in_the_explanation() {
        let app = Product {
            name: "Demo Editor".into(),
            id: "first".into(),
            ..Default::default()
        };
        let other = Product {
            name: "Demo Editor".into(),
            id: "second".into(),
            ..Default::default()
        };
        let (traces, skipped, withheld) = discover(&app, &[other]);
        assert_eq!(skipped, 1);
        assert!(traces.is_empty());
        let plan = Plan {
            app,
            traces,
            skipped,
            withheld,
            approved: HashSet::new(),
            method: None,
            restart: false,
            started: false,
            token: "test".into(),
        };
        let preview = plan.preview();
        assert_eq!(preview.withheld[0].reason, "ambiguous");
        assert!(preview.groups.is_empty());
        assert!(!plan.valid_selection(&HashSet::from(["0".into()])));
    }
    #[test]
    fn no_cleanup_without_completed_uninstall() {
        let mut p = Plan {
            withheld: vec![],
            app: Product::default(),
            token: "x".into(),
            traces: vec![],
            skipped: 0,
            approved: HashSet::new(),
            method: None,
            restart: false,
            started: false,
        };
        assert!(p.execute(HashSet::new(), true).is_err());
        assert!(p.execute(HashSet::from(["42".into()]), false).is_err());
    }
}
