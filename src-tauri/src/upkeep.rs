// Estimates use allocated storage of individual, still matching files.
// Per-device measurements are separate from logical file bytes. Changes
// by other applications may also affect the volume during the operation.
use crate::{
    cleanup,
    protection::{self, Rules},
    removal, snapshot_valid,
    volumes::{self, Source},
    Item,
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
};

#[derive(Default, Serialize)]
pub struct Estimate {
    pub groups: BTreeMap<String, BTreeMap<String, u64>>,
    pub skipped: usize,
}
fn label(p: &Path) -> String {
    volumes::anchor(p)
        .display()
        .to_string()
        .trim_start_matches(r"\\?\")
        .trim_end_matches('\\')
        .to_uppercase()
}
pub fn estimate(files: &[Item], ids: &HashSet<String>, rules: &Rules) -> Estimate {
    let mut total = Estimate::default();
    let mut seen = HashSet::new();
    let running = cleanup::running();
    for item in files.iter().filter(|i| ids.contains(&i.id)) {
        let section = protection::module(&item.kind);
        if !matches!(section, "clean" | "privacy")
            || item.locked
            || item.staged.is_some()
            || rules.covers_kind(&item.kind, &item.path)
            || cleanup::locked(&item.kind, &running)
            || !snapshot_valid(item)
        {
            total.skipped += 1;
            continue;
        }
        let Some(id) = removal::file_identity(&item.path) else {
            total.skipped += 1;
            continue;
        };
        if !seen.insert(id) {
            continue;
        }
        let Some(allocated) = volumes::allocated(&item.path) else {
            total.skipped += 1;
            continue;
        };
        if allocated == 0 {
            continue;
        }
        *total
            .groups
            .entry(label(&item.path))
            .or_default()
            .entry(section.into())
            .or_default() += allocated;
    }
    total
}
#[derive(Serialize, Clone, Debug)]
pub struct Change {
    pub drive: String,
    pub before: u64,
    pub after: u64,
}
pub struct Snapshot(Vec<Source>);
impl Snapshot {
    pub fn capture<'a>(paths: impl Iterator<Item = &'a Path>) -> Self {
        let mut sources = vec![];
        let mut seen = HashSet::new();
        for p in paths {
            let drive = volumes::anchor(p);
            if seen.insert(label(&drive)) {
                if let Ok(v) = Source::capture(&drive) {
                    sources.push(v);
                }
            }
        }
        Self(sources)
    }
    pub fn finish(self) -> Vec<Change> {
        self.0
            .into_iter()
            .filter_map(|s| {
                Some(Change {
                    drive: label(&s.drive),
                    before: s.free,
                    after: s.refresh().ok()?.free,
                })
            })
            .collect()
    }
}

pub fn start(id: &str) -> Result<&'static str, String> {
    match id {
        "index" => reindex(),
        "components" | "drives" => {
            let input = serde_json::to_vec(&serde_json::json!({"id":id}))
                .map_err(|_| crate::native::FAILED)?;
            let response =
                crate::native::query_input(include_str!("upkeep-run.ps1"), 30, Some(input))?;
            match response["state"].as_str() {
                Some("queued") => Ok("queued"),
                Some("denied") => Ok("denied"),
                _ => Ok("unavailable"),
            }
        }
        _ => Err("Неизвестная команда".into()),
    }
}
#[cfg(windows)]
fn reindex() -> Result<&'static str, String> {
    use windows::{
        core::w,
        Win32::System::{
            Com::{CoCreateInstance, CLSCTX_ALL},
            Search::{
                CSearchManager, CatalogPausedReason, CatalogStatus, ISearchManager,
                CATALOG_STATUS_IDLE,
            },
        },
    };
    crate::native::apartment(|| unsafe {
        let manager: ISearchManager = CoCreateInstance(&CSearchManager, None, CLSCTX_ALL)?;
        let catalog = manager.GetCatalog(w!("SystemIndex"))?;
        let mut status = CatalogStatus::default();
        let mut reason = CatalogPausedReason::default();
        catalog.GetCatalogStatus(&mut status, &mut reason)?;
        if status != CATALOG_STATUS_IDLE {
            return Ok("busy");
        }
        Ok(if catalog.Reindex().is_ok() {
            "queued"
        } else {
            "denied"
        })
    })
}
#[cfg(not(windows))]
fn reindex() -> Result<&'static str, String> {
    Err("Требуется Windows".into())
}

#[cfg(test)]
mod tests {
    #[test]
    fn maintenance_never_runs_caller_tasks_or_disk_cleanup() {
        for name in [
            "cleanup",
            "SilentCleanup",
            "StartComponentCleanup",
            r"\Microsoft\Windows\Defrag\ScheduledDefrag",
            "drives *",
            "",
        ] {
            assert!(super::start(name).is_err());
        }
    }

    use super::*;
    use std::fs;
    #[test]
    fn one_file_in_two_sources_counted_once_and_changed_excluded() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let path = base.join("cache.tmp");
        fs::write(&path, vec![42u8; 65536]).unwrap();
        let mut item = Item {
            path: path.clone(),
            id: "first".into(),
            kind: "temp".into(),
            size: 65536,
            modified: crate::stamp(&path.metadata().unwrap()).unwrap(),
            created: None,
            accessed: None,
            known: None,
            origin: None,
            profile: None,
            cloud: None,
            group: None,
            locked: false,
            staged: None,
            hash: None,
        };
        let rules = Rules::default();
        let ids = HashSet::from(["first".to_string(), "second".to_string()]);
        let mut items = vec![item.clone()];
        item.id = "second".into();
        items.push(item);
        let outcome = estimate(&items, &ids, &rules);
        assert_eq!(
            outcome
                .groups
                .values()
                .flat_map(|g| g.values())
                .sum::<u64>(),
            volumes::allocated(&path).unwrap()
        );
        items[0].kind = "documents".into();
        items[1].locked = true;
        assert!(estimate(&items, &ids, &rules).groups.is_empty());
        items[1].locked = false;
        fs::write(path, b"changed").unwrap();
        assert_eq!(estimate(&items, &ids, &rules).skipped, 2);
    }
}
