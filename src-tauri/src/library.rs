// Local metadata only. Each provider declares its roots and allowed data.
// A displayed OS profile, attachment or backup never becomes a deletion token.
use crate::{now, ordinary, protection::Rules, stamp, valid};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use walkdir::WalkDir;
#[derive(Clone, Serialize, Default)]
pub struct Asset {
    #[serde(skip)]
    pub document: Option<PathBuf>,
    pub id: String,
    pub name: String,
    pub path: PathBuf,
    pub owner: String,
    pub status: String,
    pub bytes: u64,
    pub count: u64,
    pub time: Option<u64>,
    pub locked: bool,
    #[serde(skip)]
    pub modified: u64,
    #[serde(skip)]
    pub identity: Option<(u64, u64)>,
}
#[derive(Clone, Serialize, Default)]
pub struct Inventory {
    pub rows: Vec<Asset>,
    pub skipped: usize,
    pub limited: bool,
    pub unavailable: Vec<String>,
    #[serde(skip)]
    pub source: Option<crate::volumes::Source>,
}
const STOP: &str = "Проверка остановлена";
const STALE: &str = "Состав или свойства объекта изменились. Повторите анализ диска.";
fn label(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string()
}
fn bytes(p: &Path, limit: u64) -> Option<Vec<u8>> {
    if !valid(p) || !fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() <= limit) {
        return None;
    }
    let mut b = Vec::new();
    fs::File::open(p)
        .ok()?
        .take(limit + 1)
        .read_to_end(&mut b)
        .ok()?;
    (b.len() <= limit as usize).then_some(b)
}
fn plist_data(p: &Path) -> Option<plist::Dictionary> {
    let data = bytes(p, 4 * 1024 * 1024)?;
    plist::Value::from_reader(Cursor::new(data))
        .ok()?
        .into_dictionary()
}
fn tag(v: &plist::Dictionary, key: &str) -> String {
    v.get(key)
        .and_then(|v| v.as_string())
        .map(|v| v.chars().take(128).collect())
        .unwrap_or_default()
}
pub mod settings;
mod thumbnails;
use settings::valid_schema;

impl Inventory {
    fn push(&mut self, mut row: Asset) {
        if self.rows.len() >= 20000 {
            self.limited = true;
            return;
        }
        if row.identity.is_none()
            && matches!(
                row.status.as_str(),
                "damaged" | "valid" | "foreign" | "backup" | "latest" | "incomplete" | "version"
            )
        {
            row.identity = crate::removal::file_identity(&row.path);
            row.modified = row
                .path
                .metadata()
                .ok()
                .and_then(|m| stamp(&m))
                .unwrap_or_default();
        }
        row.id = format!("{}-{}", now(), self.rows.len());
        self.rows.push(row)
    }
    fn dirs(&mut self, path: &Path, rules: &Rules) -> Vec<PathBuf> {
        if rules.covers(path) || matches!(path.try_exists(), Ok(false)) {
            return vec![];
        }
        if !valid(path) {
            self.skipped += 1;
            return vec![];
        }
        let Ok(entries) = fs::read_dir(path) else {
            self.skipped += 1;
            return vec![];
        };
        let mut rows = vec![];
        for e in entries {
            if rows.len() >= 5000 {
                self.limited = true;
                break;
            }
            let Ok(e) = e else {
                self.skipped += 1;
                continue;
            };
            let p = e.path();
            if !rules.covers(&p) && valid(&p) && p.is_dir() {
                rows.push(p)
            }
        }
        rows
    }
    fn inspect_backups(
        &mut self,
        paths: &[PathBuf],
        rules: &Rules,
        stop: &AtomicBool,
    ) -> Result<(), String> {
        let mut latest = HashMap::<String, usize>::new();
        for root in paths {
            for path in self.dirs(root, rules) {
                if rules.intersects(&path) {
                    continue;
                }
                let Some(data) = plist_data(&path.join("Info.plist")) else {
                    self.skipped += 1;
                    continue;
                };
                let state = plist_data(&path.join("Status.plist")).unwrap_or_default();
                let owner = tag(&data, "Device Name");
                let key = tag(&data, "Unique Identifier");
                let time = state
                    .get("Date")
                    .or_else(|| data.get("Last Backup Date"))
                    .and_then(|d| d.as_date())
                    .and_then(|d| crate::timestamp(Ok(d.into())));
                let ok = tag(&state, "SnapshotState") == "finished"
                    && !key.is_empty()
                    && time.is_some()
                    && valid(&path.join("Manifest.plist"));
                let mut row = Asset {
                    path: path.clone(),
                    name: tag(&data, "Product Type"),
                    owner,
                    status: if ok { "backup" } else { "incomplete" }.into(),
                    time,
                    locked: true,
                    ..Default::default()
                };
                for entry in WalkDir::new(&path)
                    .follow_root_links(false)
                    .follow_links(false)
                {
                    if stop.load(Ordering::Relaxed) {
                        return Err(STOP.into());
                    }
                    if row.count >= 300_000 {
                        self.limited = true;
                        break;
                    }
                    if let Ok(e) = entry {
                        if let Ok(m) = e.metadata() {
                            if !ordinary(&m) {
                                self.skipped += 1;
                                continue;
                            }
                            if m.is_file() {
                                row.bytes = row.bytes.saturating_add(m.len());
                                row.count += 1
                            }
                            continue;
                        }
                    }
                    self.skipped += 1;
                }
                if ok
                    && latest
                        .get(&key)
                        .is_none_or(|&index| self.rows[index].time < time)
                {
                    latest.insert(key, self.rows.len());
                }
                self.push(row)
            }
        }
        for i in latest.into_values() {
            self.rows[i].status = "latest".into()
        }
        Ok(())
    }
    fn versions(
        &mut self,
        root: &Path,
        owner: &str,
        rules: &Rules,
        stop: &AtomicBool,
    ) -> Result<(), String> {
        for path in self.dirs(root, rules) {
            if stop.load(Ordering::Relaxed) {
                return Err(STOP.into());
            }
            let index = path.join("entries.json");
            if rules.covers(&index) {
                continue;
            }
            let Some(data) = bytes(&index, 1024 * 1024)
                .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
            else {
                self.skipped += 1;
                continue;
            };
            let Some(url) = data["resource"]
                .as_str()
                .and_then(|s| tauri::Url::parse(s).ok())
                .filter(|v| v.scheme() == "file" && v.host().is_none())
            else {
                continue;
            };
            let Ok(document) = url.to_file_path() else {
                continue;
            };
            if rules.covers(&document) {
                continue;
            }
            let Some(entries) = data["entries"].as_array() else {
                continue;
            };
            let mut group = vec![];
            for e in entries {
                let Some(id) = e["id"].as_str().filter(|v| {
                    !v.is_empty() && !v.contains(['/', '\\', ':']) && !v.starts_with('.')
                }) else {
                    continue;
                };
                let p = path.join(id);
                if !valid(&p) || rules.covers(&p) {
                    continue;
                }
                let Ok(m) = fs::metadata(&p) else { continue };
                if !m.is_file() {
                    continue;
                }
                group.push(Asset {
                    path: p,
                    name: label(&document),
                    document: Some(document.clone()),
                    owner: format!("{owner}  {}", document.display()),
                    bytes: m.len(),
                    count: 1,
                    time: e["timestamp"].as_u64(),
                    status: "version".into(),
                    locked: true,
                    ..Default::default()
                });
            }
            group.sort_by_key(|r| std::cmp::Reverse(r.time));
            if let Some(top) = group.first_mut() {
                top.status = "latest".into()
            }
            for r in group {
                self.push(r)
            }
        }
        Ok(())
    }
    fn settings(&mut self, root: &Path, rules: &Rules) {
        for (owner, file, comments) in [
            ("Discord", "discord/settings.json", false),
            ("Visual Studio Code", "Code/User/settings.json", true),
            ("Cursor", "Cursor/User/settings.json", true),
            ("VSCodium", "VSCodium/User/settings.json", true),
            ("Windsurf", "Windsurf/User/settings.json", true),
        ] {
            let p = root.join(file);
            if rules.covers(&p) || matches!(p.try_exists(), Ok(false)) {
                continue;
            }
            let Some(b) = bytes(&p, 1024 * 1024) else {
                self.skipped += 1;
                continue;
            };
            self.push(Asset {
                name: label(&p),
                owner: owner.into(),
                path: p.clone(),
                bytes: b.len() as u64,
                count: 1,
                time: fs::metadata(&p)
                    .ok()
                    .and_then(|m| crate::timestamp(m.modified())),
                status: valid_schema(&b, comments).into(),
                locked: true,
                ..Default::default()
            })
        }
    }
    fn cached(
        &mut self,
        root: &Path,
        owner: &str,
        kind: &str,
        rules: &Rules,
        stop: &AtomicBool,
    ) -> Result<(), String> {
        if rules.covers(root) || matches!(root.try_exists(), Ok(false)) {
            return Ok(());
        }
        if !valid(root) {
            self.skipped += 1;
            return Ok(());
        }
        let mut walk = WalkDir::new(root)
            .max_depth(if kind == "mail" { 3 } else { 1 })
            .follow_root_links(false)
            .follow_links(false)
            .into_iter();
        while let Some(entry) = walk.next() {
            if stop.load(Ordering::Relaxed) {
                return Err(STOP.into());
            }
            if self.limited {
                break;
            }
            let Ok(e) = entry else {
                self.skipped += 1;
                continue;
            };
            if rules.covers(e.path()) || !valid(e.path()) {
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            }
            if !e.file_type().is_file() {
                continue;
            }
            let p = e.path();
            let name = label(p);
            let lower = name.to_lowercase();
            if kind == "thumbnails" && !thumbnails::recognized(&lower) {
                continue;
            }
            let ext = p
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_lowercase();
            if kind == "mail"
                && !matches!(
                    ext.as_str(),
                    "doc"
                        | "docx"
                        | "pptx"
                        | "xlsx"
                        | "pdf"
                        | "txt"
                        | "jpeg"
                        | "jpg"
                        | "png"
                        | "zip"
                        | "csv"
                        | "rtf"
                        | "webp"
                        | "mp4"
                )
            {
                continue;
            }
            if name.starts_with("~$") {
                continue;
            }
            let Ok(m) = e.metadata() else {
                self.skipped += 1;
                continue;
            };
            let Some(modified) = stamp(&m) else {
                self.skipped += 1;
                continue;
            };
            let mut asset = Asset {
                name,
                path: p.into(),
                owner: owner.into(),
                document: None,
                status: kind.into(),
                count: 1,
                bytes: m.len(),
                time: crate::timestamp(m.modified()),
                identity: crate::removal::file_identity(p),
                modified,
                locked: true,
                ..Default::default()
            };
            if kind == "thumbnails" {
                asset.locked = !thumbnails::available(&asset);
            }
            self.push(asset)
        }
        Ok(())
    }
    pub fn scan(kind: &str, rules: &Rules, stop: &AtomicBool) -> Result<Self, String> {
        let mut data = Self::default();
        match kind {
            "settings" => {
                if let Some(roaming) = dirs::data_dir() {
                    data.settings(&roaming, rules)
                }
            }
            "versions" => {
                if let Some(roaming) = dirs::data_dir() {
                    for (name, folder) in [
                        ("Visual Studio Code", "Code"),
                        ("Cursor", "Cursor"),
                        ("VSCodium", "VSCodium"),
                        ("Windsurf", "Windsurf"),
                    ] {
                        data.versions(
                            &roaming.join(folder).join("User/History"),
                            name,
                            rules,
                            stop,
                        )?
                    }
                }
            }
            "backups" => {
                let paths = [
                    dirs::home_dir().map(|p| p.join("Apple/MobileSync/Backup")),
                    dirs::data_dir().map(|p| p.join("Apple Computer/MobileSync/Backup")),
                ]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>();
                data.inspect_backups(&paths, rules, stop)?
            }
            "thumbnails" => {
                if let Some(local) = dirs::data_local_dir() {
                    data.cached(
                        &local.join("Microsoft/Windows/Explorer"),
                        "Windows Explorer",
                        "thumbnails",
                        rules,
                        stop,
                    )?
                }
            }
            "mail" => {
                if let Some(local) = dirs::data_local_dir() {
                    let mut roots = HashSet::new();
                    let cache = local.join("Microsoft/Windows/INetCache/Content.Outlook");
                    roots.insert(cache.clone());
                    #[cfg(windows)]
                    for v in ["16.0", "15.0", "14.0"] {
                        if let Ok(raw) = winreg::HKCU
                            .open_subkey(format!(r"Software\Microsoft\Office\{v}\Outlook\Security"))
                            .and_then(|key| key.get_value::<String, _>("OutlookSecureTempFolder"))
                        {
                            let path = PathBuf::from(raw);
                            if path.starts_with(&cache) && valid(&path) {
                                roots.insert(path);
                            }
                        }
                    }
                    for root in roots {
                        data.cached(&root, "Outlook", "mail", rules, stop)?
                    }
                    let mut seen = HashSet::new();
                    data.rows
                        .retain(|r| seen.insert(r.path.to_string_lossy().to_lowercase()));
                    for row in &mut data.rows {
                        if let Some(subdir) = row
                            .path
                            .parent()
                            .and_then(|p| p.strip_prefix(&cache).ok())
                            .and_then(|p| p.iter().next())
                            .and_then(|v| v.to_str())
                        {
                            if subdir.chars().all(|c| c.is_ascii_alphanumeric())
                                && subdir.len() <= 32
                            {
                                row.owner = format!("Outlook  {subdir}");
                            }
                        }
                    }
                    data.rows
                        .sort_by(|a, b| a.owner.cmp(&b.owner).then(b.time.cmp(&a.time)));
                }
                // Thunderbird stores original MIME parts inside the mailbox. They
                // cannot be identified as redundant local copies from a filename.
                if dirs::data_dir().is_some_and(|p| p.join("Thunderbird/Profiles").is_dir()) {
                    data.unavailable.push("Thunderbird".into())
                }
            }
            _ => return Err("Неизвестная команда".into()),
        }
        data.rows
            .sort_by(|a, b| a.owner.cmp(&b.owner).then(b.time.cmp(&a.time)));
        Ok(data)
    }
    pub fn preview(&self, id: &str, rules: &Rules) -> Result<crate::media::Preview, String> {
        let f = self
            .rows
            .iter()
            .find(|f| {
                f.id == id
                    && f.status == "mail"
                    && f.identity.is_some()
                    && crate::removal::file_identity(&f.path) == f.identity
                    && !rules.covers(&f.path)
            })
            .ok_or(STALE)?;
        crate::media::preview(&f.path, f.bytes, f.modified, false)
    }
}
const BUILD_DIRS: [(&str, &str); 4] = [
    ("target/debug/incremental", "Cargo"),
    ("target/release/incremental", "Cargo"),
    ("node_modules/.cache", "Node.js"),
    ("__pycache__", "Python"),
];
pub fn project_manifests(base: &Path) -> Vec<&'static str> {
    ["Cargo.toml", "package.json", "pyproject.toml"]
        .into_iter()
        .filter(|name| {
            let p = base.join(name);
            valid(&p) && p.is_file()
        })
        .collect()
}
const CACHE_TAG: &[u8] = b"Signature: 8a477f597d28d172789f06886806bc55";
fn recognized(base: &Path, owner: &str) -> bool {
    let manifest = match owner {
        "Cargo" => {
            let p = base.join("target/CACHEDIR.TAG");
            let mut tag = [0; CACHE_TAG.len()];
            if !valid(&p)
                || !p.is_file()
                || !fs::File::open(p)
                    .and_then(|mut f| f.read_exact(&mut tag))
                    .is_ok_and(|_| tag == CACHE_TAG)
            {
                return false;
            }
            "Cargo.toml"
        }
        "Node.js" => "package.json",
        "Python" => "pyproject.toml",
        _ => return false,
    };
    let p = base.join(manifest);
    valid(&p) && p.is_file()
}
fn build_owner(base: &Path, path: &Path) -> Option<&'static str> {
    let rel = path.strip_prefix(base).ok()?;
    let (dir, owner) = BUILD_DIRS
        .into_iter()
        .find(|(dir, _)| rel.starts_with(dir))?;
    let file = rel.strip_prefix(dir).ok()?;
    if file
        .components()
        .any(|c| c.as_os_str().to_str().is_none_or(|s| s.starts_with('.')))
    {
        return None;
    }
    let name = file.file_name()?.to_str()?.to_ascii_lowercase();
    let extension = file.extension()?.to_str()?.to_ascii_lowercase();
    match owner {
        "Cargo"
            if matches!(extension.as_str(), "o" | "obj" | "bc" | "rmeta")
                || matches!(
                    name.as_str(),
                    "dep-graph.bin" | "query-cache.bin" | "work-products.bin"
                ) =>
        {
            Some(owner)
        }
        "Node.js"
            if matches!(extension.as_str(), "cache" | "pack" | "blob")
                || name.ends_with(".pack.gz") =>
        {
            Some(owner)
        }
        "Python"
            if extension == "pyc" && (name.contains(".cpython-") || name.contains(".pypy")) =>
        {
            Some(owner)
        }
        _ => None,
    }
}
fn developer_scan(
    base: &Path,
    rules: &Rules,
    active: bool,
    stop: &AtomicBool,
) -> Result<Inventory, String> {
    let mut out = Inventory::default();
    let policy = crate::disk::Policy::new();
    for (dir, tool) in BUILD_DIRS {
        let root = base.join(dir);
        if !valid(&root) || !root.is_dir() || rules.covers(&root) || !recognized(base, tool) {
            continue;
        }
        let mut walk = WalkDir::new(&root)
            .follow_root_links(false)
            .follow_links(false)
            .into_iter();
        while let Some(entry) = walk.next() {
            if stop.load(Ordering::Relaxed) {
                return Err(STOP.into());
            }
            let Ok(e) = entry else {
                out.skipped += 1;
                continue;
            };
            let path = e.path();
            if (e.depth() > 0 && e.file_name().to_string_lossy().starts_with('.'))
                || rules.covers(path)
                || !valid(path)
            {
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            }
            if !e.file_type().is_file() {
                continue;
            }
            let Some(owner) = build_owner(base, path) else {
                continue;
            };
            let Ok(meta) = e.metadata() else {
                out.skipped += 1;
                continue;
            };
            let Some(modified) = stamp(&meta) else {
                out.skipped += 1;
                continue;
            };
            let identity = crate::removal::file_identity(path);
            let locked = active
                || meta.permissions().readonly()
                || crate::volumes::allocated(path).is_none_or(|n| n == 0)
                || identity.is_none()
                || policy.check(&crate::volumes::anchor(path), path).is_some();
            out.push(Asset {
                id: String::new(),
                path: path.into(),
                owner: owner.into(),
                document: None,
                name: label(path),
                status: "build".into(),
                count: 1,
                bytes: meta.len(),
                time: crate::timestamp(meta.modified()),
                modified,
                identity,
                locked,
            });
            if out.limited {
                break;
            }
        }
    }
    Ok(out)
}
fn building() -> bool {
    crate::cleanup::running().is_none_or(|tasks| {
        [
            "cargo.exe",
            "rustc.exe",
            "node.exe",
            "python.exe",
            "pythonw.exe",
        ]
        .iter()
        .any(|n| tasks.contains(*n))
    })
}
impl Inventory {
    pub fn project(
        source: crate::volumes::Source,
        rules: &Rules,
        stop: &AtomicBool,
    ) -> Result<Self, String> {
        if !source.folder || !valid(&source.root) {
            return Err("Выберите папку проекта".into());
        }
        let mut data = developer_scan(&source.root, rules, building(), stop)?;
        data.source = Some(source.refresh()?);
        Ok(data)
    }
    pub fn remove(
        &mut self,
        ids: &HashSet<String>,
        rules: &Rules,
    ) -> Result<crate::Outcome, String> {
        let source = self.source.as_ref().ok_or(STALE)?;
        source.writable()?;
        if building()
            || ids.is_empty()
            || self
                .rows
                .iter()
                .filter(|r| !r.locked && ids.contains(&r.id))
                .count()
                != ids.len()
        {
            return Err(STALE.into());
        }
        let mut out = crate::Outcome::default();
        let policy = crate::disk::Policy::new();
        self.rows.retain(|f| {
            if !ids.contains(&f.id) {
                return true;
            }
            if f.status != "build"
                || !valid(&f.path)
                || rules.covers(&f.path)
                || policy.check(&source.drive, &f.path).is_some()
                || build_owner(&source.root, &f.path) != Some(f.owner.as_str())
                || !recognized(&source.root, &f.owner)
                || crate::volumes::allocated(&f.path).is_none_or(|n| n == 0)
                || crate::removal::file_identity(&f.path) != f.identity
                || !fs::metadata(&f.path).is_ok_and(|m| {
                    m.is_file()
                        && !m.permissions().readonly()
                        && m.len() == f.bytes
                        && stamp(&m) == Some(f.modified)
                })
                || source.writable().is_err()
                || crate::delete_file(&f.path).is_err()
            {
                out.failed += 1;
                out.errors.insert(f.id.clone(), "changed");
                true
            } else {
                out.success.push(f.id.clone());
                false
            }
        });
        Ok(out)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn metadata_cannot_become_a_cleanup_target() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        for file in [
            "document.pdf",
            "mail.pst",
            "mail.mbox",
            "mail.ost",
            "sent.eml",
            "~$edited.docx",
            "photos.zip",
        ] {
            fs::write(base.join(file), b"test").unwrap()
        }
        let mut list = Inventory::default();
        list.cached(
            &base,
            "Test",
            "mail",
            &Rules::default(),
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_eq!(list.rows.len(), 2);
        assert!(list.rows.iter().all(|r| r.locked));
        assert!(list
            .remove(&HashSet::from([list.rows[0].id.clone()]), &Rules::default())
            .is_err());
        assert_eq!(valid_schema(b"{broken", false), "damaged");
        assert_eq!(valid_schema(b"{broken", true), "damaged");
        assert_eq!(valid_schema(b"[]", false), "foreign");
        assert_eq!(valid_schema(b"{}", true), "valid");
    }
    #[test]
    fn recognize_generated_data_without_touching_source_files() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        fs::create_dir_all(base.join("target/debug/incremental/a")).unwrap();
        for f in [
            "Cargo.toml",
            "target/CACHEDIR.TAG",
            "target/debug/incremental/a/source.rs",
            "target/debug/incremental/a/part.o",
            "other.bin",
        ] {
            fs::write(base.join(f), b"x").unwrap()
        }
        assert!(
            developer_scan(&base, &Rules::default(), false, &AtomicBool::new(false))
                .unwrap()
                .rows
                .is_empty()
        );
        fs::write(base.join("target/CACHEDIR.TAG"), CACHE_TAG).unwrap();
        let result =
            developer_scan(&base, &Rules::default(), false, &AtomicBool::new(false)).unwrap();
        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.rows[0].name, "part.o");
        assert!(
            developer_scan(&base, &Rules::default(), true, &AtomicBool::new(false))
                .unwrap()
                .rows[0]
                .locked
        )
    }
    #[test]
    fn project_excludes_source_config_vcs_and_ambiguous_binary_data() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        for f in [
            "Cargo.toml",
            "pyproject.toml",
            "package.json",
            "src/keep.rs",
            ".git/data.pack",
            "target/debug/incremental/x/private.bin",
            "target/debug/incremental/.git/a.o",
            "target/debug/incremental/dir/dep-graph.bin",
            "node_modules/.cache/.hg/example.pack",
            "node_modules/.cache/webpack/release/index.pack.gz",
            "node_modules/.cache/options.json",
            "__pycache__/module.cpython-314.pyc",
            "__pycache__/keep.py",
            "__pycache__/unknown.pyc",
        ] {
            let path = root.join(f);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"keep").unwrap();
        }
        fs::write(root.join("target/CACHEDIR.TAG"), CACHE_TAG).unwrap();
        assert_eq!(project_manifests(&root).len(), 3);
        let link = root.join("node_modules/.cache/linked.pack");
        fs::hard_link(root.join("src/keep.rs"), &link).unwrap();
        let data =
            developer_scan(&root, &Rules::default(), false, &AtomicBool::new(false)).unwrap();
        assert_eq!(data.rows.len(), 4);
        assert!(data.rows.iter().any(|r| r.path == link && r.locked));
        let generated = ["index.pack.gz", "module.cpython-314.pyc", "dep-graph.bin"];
        for file in generated {
            assert!(data.rows.iter().any(|r| r.name == file));
        }
        assert_eq!(fs::read(root.join("src/keep.rs")).unwrap(), b"keep");
    }
    #[test]
    fn backups_keep_latest_for_each_device_and_incomplete() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        for (i, key, finished) in [
            (0, "a", true),
            (1, "a", true),
            (2, "b", true),
            (3, "b", false),
        ] {
            let p = base.join(i.to_string());
            fs::create_dir(&p).unwrap();
            let mut attrs = plist::Dictionary::new();
            attrs.insert("Device Name".into(), key.into());
            attrs.insert("Unique Identifier".into(), key.into());
            plist::to_file_xml(p.join("Info.plist"), &attrs).unwrap();
            let mut status = plist::Dictionary::new();
            status.insert(
                "SnapshotState".into(),
                if finished { "finished" } else { "incomplete" }.into(),
            );
            status.insert(
                "Date".into(),
                plist::Value::Date(
                    (std::time::UNIX_EPOCH + std::time::Duration::from_secs(i + 1)).into(),
                ),
            );
            plist::to_file_binary(p.join("Status.plist"), &status).unwrap();
            fs::write(p.join("Manifest.plist"), b"example").unwrap();
        }
        let mut inv = Inventory::default();
        inv.inspect_backups(&[base], &Rules::default(), &AtomicBool::new(false))
            .unwrap();
        assert_eq!(inv.rows.iter().filter(|r| r.status == "latest").count(), 2);
        assert_eq!(
            inv.rows.iter().filter(|r| r.status == "incomplete").count(),
            1
        );
        assert!(inv.rows.iter().all(|r| r.locked));
    }
}
