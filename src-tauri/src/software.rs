// Inventory observations are never executable instructions. Re-resolve the
// installation by ID and version for each explicit action.
mod icon;
pub mod vendor;
use crate::{
    catalog::{self, Application},
    now, ordinary,
    protection::Rules,
    removal::{self, Product},
    valid,
};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};
use walkdir::WalkDir;

const CHANGED: &str = "Запись приложения изменилась. Обновите список.";
const MISSING: &str = "Список пакетов Windows недоступен";
const UNAVAILABLE: &str = "Операция недоступна для этой установки";

pub fn registered() -> Result<Vec<Application>, String> {
    Ok(removal::inventory()?
        .iter()
        .map(Product::catalog_item)
        .collect())
}

pub fn current_use() -> Result<Vec<String>, String> {
    let (_, running) = crate::tasks::snapshot()?;
    let paths = running
        .into_iter()
        .filter(|t| !t.path.is_empty())
        .map(|t| PathBuf::from(t.path.to_lowercase()))
        .collect::<Vec<_>>();
    let apps = removal::inventory()?;
    Ok(apps
        .iter()
        .filter(|a| {
            let p = a.registered_folder();
            p.parent().is_some()
                && valid(&p)
                && !removal::shared(&p, a, &apps)
                && paths
                    .iter()
                    .any(|e| e.starts_with(PathBuf::from(p.to_string_lossy().to_lowercase())))
        })
        .map(|p| p.id.clone())
        .collect())
}

pub fn folder(id: &str, version: &str) -> Result<PathBuf, String> {
    let apps = removal::inventory()?;
    let app = apps
        .iter()
        .find(|p| p.id == id && p.version == version)
        .ok_or(CHANGED)?;
    let dir = app.registered_folder();
    if dir.parent().is_none() || !valid(&dir) || !dir.is_dir() {
        return Err(UNAVAILABLE.into());
    }
    Ok(dir)
}
pub fn launch(id: &str, version: &str) -> Result<(), String> {
    let apps = removal::inventory()?;
    let app = apps
        .iter()
        .find(|p| p.id == id && p.version == version)
        .ok_or(CHANGED)?;
    let dir = app.registered_folder();
    if dir.parent().is_none()
        || !valid(&dir)
        || !dir.is_dir()
        || removal::shared(&dir, app, &apps)
        || !app.block.is_empty()
    {
        return Err(UNAVAILABLE.into());
    }
    let exe = app.launch_target().ok_or(UNAVAILABLE)?;
    #[cfg(windows)]
    {
        std::process::Command::new(exe)
            .spawn()
            .map_err(|_| UNAVAILABLE)?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = exe;
        Err(UNAVAILABLE.into())
    }
}

fn resolve_package<'a>(
    apps: &'a [Application],
    id: &str,
    version: &str,
) -> Result<&'a Application, String> {
    let mut matched = apps
        .iter()
        .filter(|p| p.native_id == id && p.state == "package");
    let app = matched.next().ok_or(CHANGED)?;
    if matched.next().is_some()
        || app.version != version
        || id.is_empty()
        || version.is_empty()
        || app.full_name.is_empty()
    {
        return Err(CHANGED.into());
    }
    if !app.block.is_empty() {
        return Err("Системный компонент защищён".into());
    }
    Ok(app)
}
pub(crate) fn package(id: &str, version: &str) -> Result<Application, String> {
    let apps = catalog::packages().ok_or(MISSING)?;
    resolve_package(&apps, id, version).cloned()
}
pub(crate) fn remove_package(
    id: &str,
    version: &str,
    full_name: &str,
    source: &Path,
) -> Result<(), String> {
    let app = package(id, version)?;
    if app.full_name != full_name || app.path != source {
        return Err(CHANGED.into());
    }
    #[cfg(windows)]
    {
        use std::{os::windows::process::CommandExt, process::Command};
        let exe = PathBuf::from(std::env::var_os("SystemRoot").ok_or(MISSING)?)
            .join("System32/WindowsPowerShell/v1.0/powershell.exe");
        let ok = Command::new(exe)
            .creation_flags(0x08000000)
            .args([
                "-NonInteractive",
                "-NoProfile",
                "-Command",
                include_str!("package-remove.ps1"),
            ])
            .env("CMW_PACKAGE_FULL", &app.full_name)
            .output()
            .is_ok_and(|r| r.status.success());
        if !ok {
            return Err("Windows не завершила удаление пакета".into());
        }
        if catalog::packages()
            .ok_or(MISSING)?
            .iter()
            .any(|p| p.native_id == id)
        {
            return Err("Программа по-прежнему установлена. Данные не удалены.".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err(UNAVAILABLE.into())
}

#[derive(Default, Serialize, Clone, Debug)]
pub struct Footprint {
    id: String,
    files: u64,
    installed: u64,
    data: u64,
    cache: u64,
    shared: u64,
    skipped: u64,
    inspected: usize,
    icon: Option<String>,
}
#[derive(Default)]
pub struct Measurements {
    token: String,
    apps: Vec<Product>,
    seen: HashSet<(u64, u64)>,
    done: HashMap<String, Footprint>,
}
impl Measurements {
    pub fn start(&mut self) -> Result<String, String> {
        *self = Self {
            token: now().to_string(),
            apps: removal::inventory()?,
            ..Default::default()
        };
        Ok(self.token.clone())
    }
    pub fn measure(
        &mut self,
        token: &str,
        ids: Vec<String>,
        rules: &Rules,
    ) -> Result<Vec<Footprint>, String> {
        if token != self.token || token.is_empty() || ids.len() > 12 {
            return Err(CHANGED.into());
        }
        let mut rows = Vec::new();
        for id in ids {
            if let Some(prev) = self.done.get(&id) {
                rows.push(prev.clone());
                continue;
            }
            let Some(app) = self.apps.iter().find(|app| app.id == id) else {
                continue;
            };
            let mut size = Footprint {
                id: id.clone(),
                ..Default::default()
            };
            if rules.product(&app.id, &app.name) {
                size.skipped += 1
            } else {
                size.icon = app
                    .icon_target()
                    .filter(|p| !rules.covers(p))
                    .and_then(icon::read);
                for (kind, path) in removal::roots_for(app) {
                    if matches!(path.try_exists(), Ok(false)) {
                        continue;
                    }
                    if !valid(&path)
                        || rules.covers(&path)
                        || removal::shared(&path, app, &self.apps)
                    {
                        size.skipped += 1;
                        continue;
                    }
                    measure_root(&path, &kind, &mut size, &mut self.seen, rules);
                }
            }
            self.done.insert(id, size.clone());
            rows.push(size);
        }
        Ok(rows)
    }
}
fn measure_root(
    base: &Path,
    kind: &str,
    size: &mut Footprint,
    seen: &mut HashSet<(u64, u64)>,
    rules: &Rules,
) {
    size.inspected += 1;
    let mut walk = WalkDir::new(base)
        .follow_links(false)
        .follow_root_links(false)
        .into_iter();
    while let Some(entry) = walk.next() {
        if size.files >= 200_000 || seen.len() >= 2_000_000 {
            size.skipped += 1;
            break;
        }
        let Ok(e) = entry else {
            size.skipped += 1;
            continue;
        };
        if rules.covers(e.path()) || !e.metadata().is_ok_and(|m| ordinary(&m)) {
            size.skipped += 1;
            if e.file_type().is_dir() {
                walk.skip_current_dir()
            }
            continue;
        }
        if !e.file_type().is_file() {
            continue;
        }
        let Some(key) = removal::file_identity(e.path()) else {
            size.skipped += 1;
            continue;
        };
        let Ok(meta) = e.metadata() else {
            size.skipped += 1;
            continue;
        };
        if !seen.insert(key) {
            size.shared += 1;
            continue;
        }
        let cache = e.path().strip_prefix(base).is_ok_and(|p| {
            p.iter().any(|s| {
                [
                    "Cache",
                    "Code Cache",
                    "GPUCache",
                    "DawnCache",
                    "ShaderCache",
                ]
                .iter()
                .any(|n| s.eq_ignore_ascii_case(n))
            })
        });
        size.files += 1;
        if kind == "Установка" {
            size.installed = size.installed.saturating_add(meta.len())
        } else if cache {
            size.cache = size.cache.saturating_add(meta.len())
        } else {
            size.data = size.data.saturating_add(meta.len())
        }
    }
}
#[derive(Serialize, Default)]
pub struct Plugin {
    name: String,
    path: PathBuf,
    owners: Vec<String>,
    vendor: String,
    version: String,
}
pub fn plugins() -> Result<Vec<Plugin>, String> {
    let mut bases = Vec::new();
    for var in ["CommonProgramFiles", "CommonProgramFiles(x86)"] {
        if let Some(p) = std::env::var_os(var) {
            bases.push(PathBuf::from(p).join("VST3"))
        }
    }
    if let Some(p) = dirs::data_local_dir() {
        bases.push(p.join("Programs/Common/VST3"))
    }
    let apps = removal::inventory()?;
    Ok(plugin_list(&bases, &apps))
}
fn plugin_list(bases: &[PathBuf], apps: &[Product]) -> Vec<Plugin> {
    let mut plugins = Vec::new();
    let mut seen = HashSet::new();
    for base in bases.iter().filter(|b| valid(b)) {
        for e in WalkDir::new(base)
            .max_depth(5)
            .follow_links(false)
            .into_iter()
            .flatten()
            .take(20000)
        {
            let path = e.path();
            if !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("vst3"))
                || !valid(path)
                || !seen.insert(path.to_string_lossy().to_lowercase())
            {
                continue;
            }
            let mut row = Plugin {
                path: path.to_owned(),
                name: path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into(),
                ..Default::default()
            };
            let info = path.join("Contents/Resources/moduleinfo.json");
            if valid(&info) && fs::metadata(&info).is_ok_and(|m| m.is_file() && m.len() < 512_000) {
                if let Some(meta) = fs::read(info)
                    .ok()
                    .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
                {
                    row.vendor = meta["Factory Info"]["Vendor"]
                        .as_str()
                        .unwrap_or_default()
                        .chars()
                        .take(140)
                        .collect();
                    row.version = meta["Version"]
                        .as_str()
                        .unwrap_or_default()
                        .chars()
                        .take(80)
                        .collect();
                }
            }
            for app in apps {
                let location = app.registered_folder();
                if !location.as_os_str().is_empty() && path.starts_with(location)
                    || !row.vendor.is_empty()
                        && row.vendor.eq_ignore_ascii_case(&app.publisher)
                        && row.name.eq_ignore_ascii_case(&app.name)
                {
                    row.owners.push(app.name.clone())
                }
            }
            plugins.push(row);
        }
    }
    plugins
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn package_recheck_rejects_protected_changed_and_ambiguous() {
        let mut app = Application {
            native_id: "a".into(),
            full_name: "abc".into(),
            version: "1".into(),
            state: "package".into(),
            ..Default::default()
        };
        assert!(resolve_package(std::slice::from_ref(&app), "a", "1").is_ok());
        assert!(resolve_package(std::slice::from_ref(&app), "a", "2").is_err());
        assert!(resolve_package(&[app.clone(), app.clone()], "a", "1").is_err());
        for block in ["system", "framework", "dependency"] {
            app.block = block.into();
            assert!(resolve_package(std::slice::from_ref(&app), "a", "1").is_err())
        }
    }
    #[test]
    fn footprint_counts_one_physical_file_once_across_apps() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let a = base.join("App");
        let b = base.join("Another");
        fs::create_dir_all(a.join("Cache")).unwrap();
        fs::create_dir_all(&b).unwrap();
        fs::write(a.join("Cache/data"), b"1234").unwrap();
        fs::hard_link(a.join("Cache/data"), b.join("data")).unwrap();
        let mut seen = HashSet::new();
        let mut size = Footprint::default();
        measure_root(&a, "Test", &mut size, &mut seen, &Rules::default());
        measure_root(&b, "Test", &mut size, &mut seen, &Rules::default());
        assert_eq!((size.cache, size.files, size.shared), (4, 1, 1));
    }
    #[test]
    fn vst_is_read_only_and_deduplicated() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        fs::create_dir(base.join("Sample.vst3")).unwrap();
        let plugins = plugin_list(&[base.clone(), base], &[]);
        assert_eq!(plugins.len(), 1);
        assert!(plugins[0].owners.is_empty());
    }
}
