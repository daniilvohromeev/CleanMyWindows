use crate::{
    catalog::Library,
    protection::{Rule, Rules},
    valid,
};
use serde::Serialize;
use serde_json::Value;
use std::{fs, path::Path};
const ERROR: &str = "Не удалось очистить данные приложения";
const REPORTS: [&str; 4] = [
    "disk-history.json",
    "observed-products.json",
    "Monitor/hardware.json",
    "Monitor/notifications.json",
];
const SETTINGS: [&str; 2] = ["libraries.json", "exclusions.json"];
#[derive(Default, Serialize)]
pub struct ResultInfo {
    pub removed: u32,
    pub skipped: u32,
}
fn known(name: &str, bytes: &[u8]) -> bool {
    let Ok(data) = serde_json::from_slice::<Value>(bytes) else {
        return false;
    };
    let hash = |s: &str| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit());
    match name {
        "exclusions.json" => serde_json::from_value::<Vec<Rule>>(data).is_ok(),
        "libraries.json" => serde_json::from_value::<Vec<Library>>(data).is_ok(),
        "observed-products.json" => data.as_array().is_some_and(|ids| {
            ids.iter().all(|v| {
                v.as_str()
                    .is_some_and(|s| hash(s.strip_prefix("v2:").unwrap_or(s)))
            })
        }),
        "disk-history.json" => data.as_array().is_some_and(|rows| {
            rows.iter().all(|r| {
                r["source"].is_string() && r["time"].is_number() && r["folders"].is_object()
            })
        }),
        "Monitor/hardware.json" => data.as_object().is_some_and(|items| {
            items.iter().all(|(k, list)| {
                hash(k)
                    && list
                        .as_array()
                        .is_some_and(|a| a.iter().all(|p| p["t"].is_number() && p["v"].is_number()))
            })
        }),
        "Monitor/notifications.json" => data
            .as_object()
            .is_some_and(|items| items.iter().all(|(k, v)| hash(k) && v.is_u64())),
        _ => false,
    }
}
fn clear_at(dir: &Path, all: bool) -> Result<ResultInfo, String> {
    if !dir.try_exists().map_err(|_| ERROR)? {
        return Ok(ResultInfo::default());
    }
    if !valid(dir) || !dir.is_dir() {
        return Err(ERROR.into());
    }
    let _guard = Rules::edit_guard(&dir.join("exclusions.json"))?;
    let mut report = ResultInfo::default();
    for name in REPORTS
        .into_iter()
        .chain(SETTINGS.into_iter().filter(|_| all))
    {
        let path = dir.join(name);
        if !path.try_exists().map_err(|_| ERROR)? {
            continue;
        }
        if valid(&path)
            && path
                .metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= 24 * 1024 * 1024)
            && fs::read(&path).is_ok_and(|v| known(name, &v))
            && fs::remove_file(&path).is_ok()
        {
            report.removed += 1;
        } else {
            report.skipped += 1;
        }
    }
    let monitor = dir.join("Monitor");
    if valid(&monitor) {
        let _ = fs::remove_dir(monitor);
    }
    Ok(report)
}
pub fn clear(all: bool) -> Result<ResultInfo, String> {
    clear_at(Rules::config()?.parent().ok_or(ERROR)?, all)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cleanup_preserves_unknown_files_and_every_legacy_vault() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let dir = base.join("CleanMyWindows");
        let vault = base.join("CleanMyWindows.vault");
        fs::create_dir(&dir).unwrap();
        fs::create_dir(&vault).unwrap();
        for p in [
            dir.join("unrelated.json"),
            vault.join("item.json"),
            dir.join("exclusions.json"),
            dir.join("observed-products.json"),
        ] {
            fs::write(&p, "[]").unwrap();
        }
        fs::write(dir.join("libraries.json"), "user file").unwrap();
        let reports = clear_at(&dir, false).unwrap();
        assert_eq!(reports.removed, 1);
        assert!(dir.join("exclusions.json").exists());
        let full = clear_at(&dir, true).unwrap();
        assert_eq!(full.removed, 1);
        assert_eq!(full.skipped, 1);
        for p in [
            dir.join("unrelated.json"),
            vault.join("item.json"),
            dir.join("libraries.json"),
        ] {
            assert!(p.is_file())
        }
        assert_eq!(clear_at(&dir, true).unwrap().removed, 0);
    }
}
