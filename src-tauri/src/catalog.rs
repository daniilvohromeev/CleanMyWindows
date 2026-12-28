// Local, read-only evidence. A launcher manifest can protect data but cannot
// authorize an uninstall, execute a command or grant deletion rights.
use crate::{
    now,
    protection::local_path,
    removal::Product,
    valid,
    volumes::{self, Source},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

const LIMIT: usize = 16000;
const OFFLINE: &str = "Библиотека недоступна или диск изменился";
const CONFIG: &str = "Не удалось прочитать список библиотек";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Library {
    pub id: String,
    pub root: PathBuf,
}
impl Library {
    fn location() -> Result<PathBuf, String> {
        Ok(crate::protection::Rules::config()?.with_file_name("libraries.json"))
    }
    pub fn all() -> Result<Vec<Self>, String> {
        let p = Self::location()?;
        if matches!(p.try_exists(), Ok(false)) {
            return Ok(vec![]);
        }
        let data = small_file(&p).ok_or(CONFIG)?;
        let list: Vec<Self> = serde_json::from_slice(&data).map_err(|_| CONFIG)?;
        if list.len() > 100
            || list
                .iter()
                .any(|l| !local_path(&l.root) || l.root.parent().is_none())
        {
            return Err(CONFIG.into());
        }
        Ok(list)
    }
    pub fn change(source: Option<Source>, remove: Option<&str>) -> Result<(), String> {
        let mut list = Self::all()?;
        match (source, remove) {
            (Some(s), None) if s.folder => {
                let verified = s.refresh()?;
                list.retain(|l| l.root != verified.root);
                list.push(Self {
                    id: verified.id,
                    root: verified.root,
                });
            }
            (None, Some(id)) => list.retain(|l| l.id != id),
            _ => return Err("Выберите папку библиотеки".into()),
        }
        if list.len() > 100 {
            return Err("Достигнут лимит библиотек".into());
        }
        let p = Self::location()?;
        let root = p.parent().ok_or(CONFIG)?;
        if !root.exists() {
            fs::create_dir_all(root).map_err(|_| CONFIG)?
        }
        if !valid(root) {
            return Err(CONFIG.into());
        }
        let tmp = root.join(format!("catalog-{}.tmp", now()));
        let mut file = fs::File::create_new(&tmp).map_err(|_| CONFIG)?;
        serde_json::to_writer(&mut file, &list).map_err(|_| CONFIG)?;
        file.sync_all().map_err(|_| CONFIG)?;
        drop(file);
        fs::rename(tmp, p).map_err(|_| CONFIG.into())
    }
    fn available(&self) -> bool {
        Source::capture(&self.root).is_ok_and(|s| s.id == self.id)
    }
}
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
#[serde(default)]
pub struct Application {
    pub name: String,
    pub source: String,
    pub product: Option<String>,
    pub path: PathBuf,
    pub native_id: String,
    pub version: String,
    pub publisher: String,
    pub state: String,
    pub block: String,
    pub issue: String,
    #[serde(skip_serializing)]
    pub full_name: String,
    pub launchable: bool,
    pub vendor: Option<String>,
    pub estimate: u64,
}
#[derive(Serialize, Default)]
pub struct Catalog {
    pub apps: Vec<Application>,
    pub libraries: Vec<Library>,
    pub offline: Vec<PathBuf>,
    pub issues: Vec<String>,
    pub drives: Vec<PathBuf>,
    #[serde(skip)]
    seen: HashMap<String, usize>,
}
fn key(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}
fn small_file(path: &Path) -> Option<Vec<u8>> {
    if !local_path(path) || !valid(path) {
        return None;
    }
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || meta.len() > 4 * 1024 * 1024 {
        return None;
    }
    use std::io::Read;
    let mut data = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(4 * 1024 * 1024 + 1)
        .read_to_end(&mut data)
        .ok()?;
    (data.len() <= 4 * 1024 * 1024).then_some(data)
}
fn label(p: &Path) -> String {
    p.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string()
}
fn same_root(a: &Path, b: &Path) -> bool {
    a.as_os_str().eq_ignore_ascii_case(b.as_os_str())
}
fn classify(text: &str) -> &'static str {
    let t = text.to_lowercase().replace('/', "\\");
    for (name, markers) in [
        ("Steam", &["steam app ", "\\steamapps\\", "steam://"][..]),
        ("Epic Games", &["epic games", "epicgameslauncher"][..]),
        ("Xbox", &["xboxgames", "gamelaunchhelper.exe"][..]),
        (
            "EA",
            &[
                "ea games",
                "electronic arts",
                "origin games",
                "\\ea desktop\\",
            ][..],
        ),
        ("Ubisoft", &["ubisoft", "uplay"][..]),
        ("Battle.net", &["battle.net", "blizzard"][..]),
    ] {
        if markers.iter().any(|s| t.contains(s)) {
            return name;
        }
    }
    "Win32"
}
// KeyValues files use escaped backslashes. Only read quoted scalar pairs,
// never accept a relative manifest directory containing a path separator.
fn pairs(data: &[u8]) -> Vec<(String, String)> {
    String::from_utf8_lossy(data)
        .lines()
        .filter_map(|line| {
            let line = line.trim_start_matches('\u{feff}').trim();
            if !line.starts_with('"') {
                return None;
            }
            let mut parts = line.split('"');
            parts.next()?;
            let k = parts.next()?;
            if !parts.next()?.trim().is_empty() {
                return None;
            }
            let v = parts.next()?;
            if k.len() > 128 || v.len() > 4096 {
                return None;
            }
            Some((k.to_ascii_lowercase(), v.replace("\\\\", "\\")))
        })
        .collect()
}
fn steam_manifest(p: &Path) -> Option<Application> {
    let info: HashMap<_, _> = pairs(&small_file(p)?).into_iter().collect();
    let dir = info.get("installdir")?;
    if dir.is_empty() || dir.contains(['/', '\\', ':']) || dir == "." || dir == ".." {
        return None;
    }
    let app_id = info.get("appid")?;
    if app_id.is_empty() || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some(Application {
        name: info.get("name")?.clone(),
        source: "Steam".into(),
        path: p.parent()?.join("common").join(dir),
        native_id: app_id.clone(),
        state: "manifest".into(),
        ..Default::default()
    })
}
fn epic_manifest(p: &Path) -> Option<Application> {
    let json: serde_json::Value = serde_json::from_slice(&small_file(p)?).ok()?;
    let path = PathBuf::from(json.get("InstallLocation")?.as_str()?);
    if !local_path(&path) {
        return None;
    }
    Some(Application {
        name: json.get("DisplayName")?.as_str()?.into(),
        native_id: json["AppName"].as_str().unwrap_or_default().into(),
        state: "manifest".into(),
        version: json["AppVersionString"].as_str().unwrap_or_default().into(),
        source: "Epic Games".into(),
        path,
        ..Default::default()
    })
}
fn directory(p: &Path) -> bool {
    local_path(p) && p.is_dir() && valid(p)
}
fn children(p: &Path, limit: usize) -> Vec<PathBuf> {
    if !directory(p) {
        return vec![];
    }
    fs::read_dir(p)
        .into_iter()
        .flatten()
        .take(limit)
        .flatten()
        .map(|d| d.path())
        .collect()
}
fn steam_roots(default: &[PathBuf]) -> Vec<PathBuf> {
    let mut result = Vec::new();
    for dir in default {
        if !directory(dir) {
            continue;
        }
        let apps = dir.join("steamapps");
        if !directory(&apps) {
            continue;
        }
        result.push(dir.clone());
        if let Some(data) = small_file(&apps.join("libraryfolders.vdf")) {
            for (k, v) in pairs(&data) {
                if k == "path" || (!k.is_empty() && k.bytes().all(|b| b.is_ascii_digit())) {
                    let extra = PathBuf::from(v);
                    if local_path(&extra) {
                        result.push(extra)
                    }
                }
            }
        }
    }
    result
}
impl Catalog {
    fn issue(&mut self, issue: &str) {
        if !self.issues.iter().any(|s| s == issue) {
            self.issues.push(issue.into())
        }
    }
    fn disconnected(&mut self, p: &Path) {
        if !self.offline.iter().any(|d| same_root(d, p)) {
            self.offline.push(p.into());
            self.issue(OFFLINE)
        }
    }
    fn add(&mut self, app: Application) {
        if app.name.trim().is_empty() || app.name.len() > 512 {
            return;
        }
        if self.apps.len() >= LIMIT {
            self.issue("Достигнут лимит каталога");
            return;
        }
        let key = if app.product.is_some() {
            format!("registered:{:?}", app.product)
        } else if !app.native_id.is_empty() {
            format!("{}:{}", app.source, app.native_id.to_lowercase())
        } else {
            format!("{}:{}", app.source, app.path.display()).to_lowercase()
        };
        let path = app.path.to_string_lossy().to_lowercase();
        if self.seen.contains_key(&key) {
            return;
        }
        // Merge multiple observations of a single installation. Identical
        // titles alone never establish an identity or grant an action.
        if app.state == "package"
            && !path.is_empty()
            && self.seen.get(&path).is_some_and(|i| {
                let prev = &self.apps[*i];
                prev.product.is_some()
                    && self::key(&app.name) == self::key(&prev.name)
                    && !app.publisher.trim().is_empty()
                    && self::key(&app.publisher) == self::key(&prev.publisher)
            })
        {
            self.seen.insert(key, *self.seen.get(&path).unwrap());
            return;
        }
        if app.product.is_none() && !path.is_empty() && app.state != "package" {
            if let Some(i) = self.seen.get(&path) {
                let existing = &mut self.apps[*i];
                if existing.source == "Win32" || existing.state == "folder" {
                    existing.source = app.source;
                    existing.native_id = app.native_id;
                    existing.state = app.state;
                }
                return;
            }
        }
        if !path.is_empty() {
            self.seen.insert(path, self.apps.len());
        }
        self.seen.insert(key, self.apps.len());
        self.apps.push(app);
    }
    fn known_drive(&self, path: &Path) -> bool {
        local_path(path)
            && self
                .drives
                .iter()
                .any(|d| same_root(d, &volumes::anchor(path)))
    }
    fn steam(&mut self, root: &Path) {
        if !self.known_drive(root) || !directory(root) {
            self.disconnected(root);
            return;
        }
        let dir = root.join("steamapps");
        if !directory(&dir) {
            self.disconnected(root);
            return;
        }
        for p in children(&dir, 10000) {
            let file = label(&p).to_lowercase();
            if file.starts_with("appmanifest_") && file.ends_with(".acf") {
                if let Some(app) = steam_manifest(&p) {
                    self.add(app)
                } else {
                    self.issue("Не удалось прочитать часть манифестов")
                }
            }
        }
    }
    fn epic(&mut self, dir: &Path) {
        for p in children(dir, 5000) {
            if !p
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("item"))
            {
                continue;
            }
            if let Some(app) = epic_manifest(&p) {
                if !self.known_drive(&app.path) {
                    self.disconnected(&volumes::anchor(&app.path))
                }
                self.add(app)
            } else {
                self.issue("Не удалось прочитать часть манифестов")
            }
        }
    }
    fn folder(&mut self, path: &Path, source: &str) {
        if !directory(path) {
            return;
        }
        let is_title = |f: &Path| {
            f.is_file() && f.extension().is_some_and(|s| s.eq_ignore_ascii_case("exe")) && valid(f)
        };
        if source == "Portable" && children(path, 500).iter().any(|p| is_title(p)) {
            self.add(Application {
                name: label(path),
                path: path.into(),
                source: source.into(),
                state: "folder".into(),
                ..Default::default()
            })
        }
        for p in children(path, 2048) {
            if !directory(&p) {
                continue;
            }
            if !children(&p, 400).iter().any(|f| is_title(f))
                && ![
                    "Content/MicrosoftGame.Config",
                    ".build.info",
                    "__Installer",
                    "Engine",
                    "Binaries",
                ]
                .iter()
                .any(|file| valid(&p.join(file)))
            {
                continue;
            }
            self.add(Application {
                name: label(&p),
                source: source.into(),
                state: "folder".into(),
                path: p,
                ..Default::default()
            });
        }
    }
    pub fn owner(&self, name: &str) -> Option<&Application> {
        let q = key(name);
        if q.len() < 4 {
            return None;
        }
        self.apps.iter().find(|app| {
            let title = key(&app.name);
            title == q
                || key(&label(&app.path)) == q
                || (!app.native_id.is_empty() && key(&app.native_id) == q)
        })
    }
    pub fn inspect() -> Result<Self, String> {
        let mut out = Self::default();
        let drives = volumes::list();
        out.drives = drives.iter().map(|s| s.drive.clone()).collect();
        let products = crate::removal::inventory()?;
        for p in &products {
            out.add(p.catalog_item())
        }
        for app in packages().unwrap_or_else(|| {
            out.issue("Список пакетов Windows недоступен");
            vec![]
        }) {
            out.add(app)
        }
        let mut steam = steam_locations();
        for drive in &drives {
            if drive.removable {
                continue;
            }
            for folder in [
                "SteamLibrary",
                "Steam",
                "Program Files (x86)/Steam",
                "Program Files/Steam",
            ] {
                steam.push(drive.root.join(folder));
            }
            for (source, dir) in [
                ("Xbox", "XboxGames"),
                ("EA", "EA Games"),
                ("EA", "Origin Games"),
                ("EA", "Program Files/EA Games"),
                ("EA", "Program Files (x86)/Origin Games"),
                ("Epic Games", "Epic Games"),
                ("Epic Games", "Program Files/Epic Games"),
                (
                    "Ubisoft",
                    "Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games",
                ),
                ("Ubisoft", "Ubisoft Game Launcher/games"),
                ("Battle.net", "Battle.net"),
                ("Battle.net", "Blizzard Games"),
            ] {
                out.folder(&drive.root.join(dir), source)
            }
        }
        if let Some(dir) = std::env::var_os("ProgramData") {
            out.epic(&PathBuf::from(dir).join("Epic/EpicGamesLauncher/Data/Manifests"))
        }
        for saved in Library::all()? {
            if saved.available() {
                steam.push(saved.root.clone());
                out.folder(&saved.root, "Portable");
            } else {
                out.disconnected(&saved.root)
            }
            out.libraries.push(saved);
        }
        let mut visited = HashSet::new();
        for dir in steam_roots(&steam) {
            if visited.insert(dir.to_string_lossy().to_lowercase()) {
                out.steam(&dir)
            }
        }
        out.apps.sort_by_key(|a| a.name.to_lowercase());
        out.seen.clear();
        Ok(out)
    }
}
impl Product {
    pub fn catalog_item(&self) -> Application {
        let location = self.registered_folder();
        let source = classify(&format!(
            "{} {} {}",
            location.display(),
            self.publisher,
            self.record_name()
        ));
        Application {
            name: self.name.clone(),
            publisher: self.publisher.clone(),
            version: self.version.clone(),
            product: Some(self.id.clone()),
            path: location,
            source: source.into(),
            state: "registered".into(),
            estimate: self.size,
            block: self.block.clone(),
            launchable: self.launch_target().is_some(),
            vendor: crate::software::vendor::route(self).map(str::to_owned),
            ..Default::default()
        }
    }
}

#[cfg(windows)]
fn steam_locations() -> Vec<PathBuf> {
    use winreg::{HKCU, HKLM};
    [
        (&HKCU, r"Software\Valve\Steam", "SteamPath"),
        (&HKLM, r"Software\WOW6432Node\Valve\Steam", "InstallPath"),
        (&HKLM, r"Software\Valve\Steam", "InstallPath"),
    ]
    .into_iter()
    .filter_map(|(h, k, v)| {
        h.open_subkey(k)
            .ok()?
            .get_value::<String, _>(v)
            .ok()
            .map(PathBuf::from)
    })
    .filter(|p| local_path(p))
    .collect()
}
#[cfg(not(windows))]
fn steam_locations() -> Vec<PathBuf> {
    vec![]
}

#[cfg(windows)]
pub(crate) fn packages() -> Option<Vec<Application>> {
    use std::os::windows::process::CommandExt;
    let root = PathBuf::from(std::env::var_os("SystemRoot")?);
    let output =
        std::process::Command::new(root.join("System32/WindowsPowerShell/v1.0/powershell.exe"))
            .creation_flags(0x08000000)
            .args([
                "-NonInteractive",
                "-NoProfile",
                "-Command",
                include_str!("packages.ps1"),
            ])
            .output()
            .ok()?;
    if !output.status.success() || output.stdout.len() > 12 * 1024 * 1024 {
        return None;
    }
    serde_json::from_slice(&output.stdout).ok()
}
#[cfg(not(windows))]
pub(crate) fn packages() -> Option<Vec<Application>> {
    Some(vec![])
}

// Refresh the executable evidence independently of the disk map. Include
// fixed disks and explicitly selected portable directories only.
pub fn verify_executables(
    stop: &AtomicBool,
    mut event: impl FnMut(usize, &str),
) -> Result<(HashSet<String>, Catalog), String> {
    let mut catalog = Catalog::inspect()?;
    let mut exes = HashSet::new();
    let mut total = 0;
    let mut checked = HashSet::new();
    for source in volumes::list()
        .into_iter()
        .filter(|s| !s.removable || s.system)
    {
        if stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        let start = total;
        match crate::disk::executable_names(&source.root, stop, |n, folder| {
            total = start + n;
            event(total, folder)
        }) {
            Ok(list) if source.refresh().is_ok() => {
                checked.insert(source.drive);
                exes.extend(list);
            }
            _ if stop.load(Ordering::Relaxed) => return Err("Проверка остановлена".into()),
            _ => catalog.disconnected(&source.root),
        }
    }
    if !checked
        .iter()
        .any(|p| crate::disk::system_root().is_ok_and(|s| same_root(&s, p)))
    {
        return Err("Системный диск не проверен".into());
    }
    for l in catalog.libraries.clone() {
        if !l.available() || checked.contains(&volumes::anchor(&l.root)) {
            continue;
        }
        let start = total;
        match crate::disk::executable_names(&l.root, stop, |n, folder| {
            total = start + n;
            event(total, folder)
        }) {
            Ok(list) if l.available() => exes.extend(list),
            _ if stop.load(Ordering::Relaxed) => return Err("Проверка остановлена".into()),
            _ => catalog.disconnected(&l.root),
        }
    }
    catalog.drives = checked.into_iter().collect();
    catalog.drives.sort();
    Ok((exes, catalog))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manifest_names_win_over_install_dir_and_traversal_is_ignored() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let s = base.join("SteamLibrary/steamapps");
        fs::create_dir_all(&s).unwrap();
        fs::write(
            s.join("appmanifest_13.acf"),
            "\"appid\" \"13\"\n\"name\" \"Slay the Spire\"\n\"installdir\" \"SlayTheSpire\"\n",
        )
        .unwrap();
        fs::write(
            s.join("appmanifest_42.acf"),
            "\"appid\" \"42\"\n\"name\" \"Bogus\"\n\"installdir\" \"../other\"\n",
        )
        .unwrap();
        let mut cat = Catalog::default();
        cat.drives.push(volumes::anchor(&base));
        cat.steam(s.parent().unwrap());
        assert_eq!(cat.apps.len(), 1);
        assert!(cat
            .owner("SlayTheSpire")
            .unwrap()
            .path
            .ends_with("common/SlayTheSpire"));
        assert!(!cat.issues.is_empty());
    }
    #[test]
    fn linked_steam_libraries_and_epic_are_recognized() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let s = root.join("steamapps");
        let extra = root.join("Extra Games");
        fs::create_dir_all(&s).unwrap();
        fs::create_dir_all(&extra).unwrap();
        fs::write(
            s.join("libraryfolders.vdf"),
            format!(
                "\"path\" \"{}\"\n",
                extra.display().to_string().replace('\\', "\\\\")
            ),
        )
        .unwrap();
        assert!(steam_roots(std::slice::from_ref(&root)).contains(&extra));
        let json = serde_json::json!({"AppName":"racing_8","InstallLocation":extra.join("Racing"),"DisplayName":"Racing Title"});
        fs::write(root.join("sample.item"), json.to_string()).unwrap();
        let mut cat = Catalog::default();
        cat.drives.push(volumes::anchor(&root));
        cat.epic(&root);
        assert_eq!(cat.owner("Racing Title").unwrap().source, "Epic Games");
        assert!(cat.offline.is_empty());
    }
    #[test]
    fn merge_only_strong_installation_identities() {
        let mut c = Catalog::default();
        let app = Application {
            name: "Editor".into(),
            path: "Apps/Editor".into(),
            product: Some("one".into()),
            publisher: "Example".into(),
            source: "Win32".into(),
            ..Default::default()
        };
        c.add(app.clone());
        let mut store = Application {
            product: None,
            state: "package".into(),
            source: "MSIX".into(),
            native_id: "p".into(),
            ..app
        };
        c.add(store.clone());
        assert_eq!(c.apps.len(), 1);
        store.path = "Other/Editor".into();
        store.native_id = "other".into();
        c.add(store);
        assert_eq!(c.apps.len(), 2)
    }
    #[test]
    fn discover_portable_folders_and_launcher_hints() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        fs::create_dir(root.join("Game")).unwrap();
        fs::write(root.join("Game/Test.exe"), b"fixture").unwrap();
        fs::create_dir(root.join("Pictures")).unwrap();
        let mut cat = Catalog::default();
        cat.folder(&root, "Portable");
        assert_eq!(cat.apps.len(), 1);
        assert_eq!(classify("Steam App 13"), "Steam");
        assert_eq!(classify("Blizzard Entertainment"), "Battle.net");
        assert_eq!(classify("Ubisoft Game Launcher"), "Ubisoft");
        assert_eq!(classify("Electronic Arts"), "EA");
        assert_eq!(classify("D:/XboxGames/Title"), "Xbox");
    }
}
