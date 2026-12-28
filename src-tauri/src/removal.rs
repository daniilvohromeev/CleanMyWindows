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
mod receipt;
pub(crate) fn file_identity(path: &Path) -> Option<(u64, u64)> {
    receipt::identity(path)
}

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
    pub fn launch(_: &Product) -> Result<bool, String> {
        Err("Требуется Windows".into())
    }
    pub fn removed(_: &Product) -> Result<bool, String> {
        Ok(false)
    }
    pub fn state(_: &Binding) -> Option<&'static str> {
        None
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
    msi: Option<String>,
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
    withheld: Vec<Withheld>,
    token: String,
    groups: Vec<Group>,
    skipped: usize,
}
#[derive(Serialize, Default)]
pub struct ResultInfo {
    lines: Vec<receipt::ResultLine>,
    pub pending: bool,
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
                || path
                    .file_name()
                    .and_then(|v| v.to_str())
                    .is_some_and(|s| eq(s, &other.publisher)))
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
            let before = inventory()?;
            if !before.contains(&self.app) {
                return Err("Запись приложения изменилась. Обновите список.".into());
            }
            self.approved = ids;
            let completed = platform::launch(&self.app)?;
            self.started = true;
            if !completed {
                return Ok(ResultInfo {
                    pending: true,
                    ..Default::default()
                });
            }
        } else if !self.started {
            return Err("Сначала запустите удаление программы".into());
        }
        if !platform::removed(&self.app)? {
            return Ok(ResultInfo {
                pending: true,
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
        result.skipped = skipped.max(missed);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
            started: false,
        };
        assert!(p.execute(HashSet::new(), true).is_err());
        assert!(p.execute(HashSet::from(["42".into()]), false).is_err());
    }
}
