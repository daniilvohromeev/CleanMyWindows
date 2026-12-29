// Diagnostic inventory only. None of these sizes is added to a cleanup plan.
// In particular virtual disks and model stores are managed by their owner.
use crate::{ordinary, protection::local_path, valid, volumes};
use serde::Serialize;
use std::{
    collections::HashSet,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};
use walkdir::WalkDir;

#[derive(Serialize, Clone)]
pub struct Area {
    pub name: String,
    pub path: PathBuf,
    pub kind: String,
    pub bytes: u64,
    pub files: u64,
    pub skipped: u64,
    pub limited: bool,
    pub large: Vec<Weight>,
}
#[derive(Serialize, Clone)]
pub struct Weight {
    pub name: String,
    pub bytes: u64,
}

pub fn models_root() -> Option<PathBuf> {
    std::env::var_os("OLLAMA_MODELS")
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|p| p.join(".ollama/models")))
}

fn paths() -> Vec<(&'static str, String, PathBuf)> {
    let mut list = Vec::new();
    if let Some(home) = dirs::home_dir() {
        for (kind, name, folder) in [
            ("models", "LM Studio", ".lmstudio/models"),
            ("models", "LM Studio", ".cache/lm-studio/models"),
            ("models", "Hugging Face", ".cache/huggingface/hub"),
            ("tools", "Gradle", ".gradle/caches"),
            ("tools", "Maven", ".m2/repository"),
            ("tools", "NuGet", ".nuget/packages"),
            ("tools", "Cargo", ".cargo/registry/cache"),
            ("tools", "Yarn", ".yarn/berry/cache"),
        ] {
            list.push((kind, name.into(), home.join(folder)))
        }
    }
    if let Some(dir) = models_root() {
        list.push(("models", "Ollama".into(), dir))
    }
    if let Some(local) = dirs::data_local_dir() {
        for (kind, name, folder) in [
            ("tools", "npm", "npm-cache/_cacache"),
            ("tools", "pip", "pip/Cache"),
            ("tools", "pnpm", "pnpm/store"),
            ("tools", "Yarn", "Yarn/Cache"),
            ("virtual", "Docker Desktop", "Docker/wsl"),
            ("virtual", "WSL", "wsl"),
        ] {
            list.push((kind, name.into(), local.join(folder)))
        }
    }
    #[cfg(windows)]
    {
        if let Ok(key) = winreg::HKCU.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Lxss")
        {
            for id in key.enum_keys().flatten() {
                let Ok(distro) = key.open_subkey(&id) else {
                    continue;
                };
                let Ok(base) = distro.get_value::<String, _>("BasePath") else {
                    continue;
                };
                let name = distro
                    .get_value::<String, _>("DistributionName")
                    .unwrap_or(id);
                let root = PathBuf::from(base);
                if list
                    .iter()
                    .any(|(k, _, p)| *k == "virtual" && root.starts_with(p))
                {
                    continue;
                }
                list.push(("virtual", format!("WSL {name}"), root))
            }
        }
    }
    list
}
fn count(
    kind: &str,
    name: String,
    path: PathBuf,
    stop: &AtomicBool,
    event: &mut impl FnMut(usize, &str),
    total: &mut usize,
) -> Result<Area, String> {
    let mut area = Area {
        name,
        kind: kind.into(),
        path: path.clone(),
        bytes: 0,
        files: 0,
        skipped: 0,
        limited: false,
        large: Vec::new(),
    };
    if !valid(&path) {
        area.skipped = 1;
        return Ok(area);
    }
    let mut walker = WalkDir::new(&path)
        .follow_root_links(false)
        .follow_links(false)
        .into_iter();
    while let Some(entry) = walker.next() {
        if stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        let Ok(e) = entry else {
            area.skipped += 1;
            continue;
        };
        let Ok(m) = e.metadata() else {
            area.skipped += 1;
            if e.file_type().is_dir() {
                walker.skip_current_dir()
            }
            continue;
        };
        if !ordinary(&m) {
            area.skipped += 1;
            if m.is_dir() {
                walker.skip_current_dir()
            }
            continue;
        }
        if !m.is_file() {
            continue;
        }
        *total += 1;
        if (*total).is_multiple_of(300) {
            event(*total, &area.name)
        }
        if area.files >= 250_000 {
            area.limited = true;
            break;
        }
        if kind == "virtual"
            && !e
                .path()
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("vhdx") || s.eq_ignore_ascii_case("vhd"))
        {
            continue;
        }
        let size = if kind == "virtual" {
            volumes::allocated(e.path()).unwrap_or(m.len())
        } else {
            m.len()
        };
        area.bytes = area.bytes.saturating_add(size);
        area.files += 1;
        if kind != "tools" && size > 10 * 1024 * 1024 {
            area.large.push(Weight {
                name: e
                    .path()
                    .strip_prefix(&path)
                    .unwrap_or(e.path())
                    .display()
                    .to_string(),
                bytes: size,
            });
            area.large.sort_by_key(|r| std::cmp::Reverse(r.bytes));
            area.large.truncate(12);
        }
    }
    Ok(area)
}
pub fn inspect(stop: &AtomicBool, mut event: impl FnMut(usize, &str)) -> Result<Vec<Area>, String> {
    let mut result = Vec::new();
    let mut seen = HashSet::new();
    let mut total = 0;
    for (kind, name, path) in paths() {
        if !local_path(&path)
            || path.parent().is_none()
            || matches!(path.try_exists(), Ok(false))
            || !seen.insert(path.to_string_lossy().to_lowercase())
        {
            continue;
        }
        event(total, &name);
        result.push(count(kind, name, path, stop, &mut event, &mut total)?)
    }
    result.sort_by_key(|a| std::cmp::Reverse(a.bytes));
    Ok(result)
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Bin {
    pub source: String,
    pub drive: PathBuf,
    pub count: i64,
    pub bytes: i64,
}
#[cfg(windows)]
pub fn bin(source: &volumes::Source) -> Option<Bin> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{SHQueryRecycleBinW, SHQUERYRBINFO};
    let root: Vec<_> = source
        .drive
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut result: SHQUERYRBINFO = unsafe { std::mem::zeroed() };
    result.cbSize = std::mem::size_of::<SHQUERYRBINFO>() as u32;
    if unsafe { SHQueryRecycleBinW(root.as_ptr(), &mut result) } < 0 {
        return None;
    }
    Some(Bin {
        source: source.id.clone(),
        drive: source.drive.clone(),
        count: result.i64NumItems,
        bytes: result.i64Size,
    })
}
#[cfg(not(windows))]
pub fn bin(_source: &volumes::Source) -> Option<Bin> {
    None
}
pub fn bins() -> Vec<Bin> {
    volumes::list().iter().filter_map(bin).collect()
}
pub fn empty(previous: &Bin, rules: &crate::protection::Rules) -> Result<Bin, String> {
    let source = volumes::resolve(&previous.source, &[])?;
    source.writable()?;
    if rules.intersects(&source.drive.join("$Recycle.Bin")) {
        return Err(crate::protection::LOCKED.into());
    }
    if previous.count <= 0 || bin(&source).as_ref() != Some(previous) {
        return Err("Содержимое корзины изменилось. Повторите проверку.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::{
            SHEmptyRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND,
        };
        let root: Vec<_> = source
            .drive
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        // The user has confirmed this reviewed drive in the app.
        let flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND;
        if unsafe { SHEmptyRecycleBinW(std::ptr::null_mut(), root.as_ptr(), flags) } < 0 {
            return Err("Корзина не очищена".into());
        }
        bin(&source).ok_or_else(|| "Обновите список".into())
    }
    #[cfg(not(windows))]
    Err("Требуется Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn resources_are_counted_and_never_deleted() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        fs::write(base.join("data"), "content").unwrap();
        let run = |kind: &str, cancel: bool| {
            count(
                kind,
                "Example".into(),
                base.clone(),
                &AtomicBool::new(cancel),
                &mut |_, _| {},
                &mut 0,
            )
        };
        assert_eq!(run("virtual", false).unwrap().files, 0);
        assert_eq!(run("tools", false).unwrap().bytes, 7);
        assert!(run("models", true).is_err());
        assert!(base.join("data").exists())
    }
}
