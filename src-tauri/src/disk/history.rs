// Opt-in, bounded history. Names of files are never written to the snapshot.
// Each directory accounts only for its direct files to avoid counting the
// same growth at every level of a tree.
use super::{fs, Path, PathBuf, Tree};
use crate::{now, valid};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{self, Write};

const UNAVAILABLE: &str = "Не удалось прочитать историю диска";
const SAVE: &str = "Не удалось сохранить историю диска";
const CAP: usize = 4096;
const MAX_SIZE: usize = 24 * 1024 * 1024;

#[derive(Clone, Serialize, Deserialize, Default)]
struct Snapshot {
    source: String,
    token: String,
    time: u64,
    free: u64,
    partial: bool,
    folders: HashMap<PathBuf, u64>,
}
#[derive(Serialize, Clone, Debug)]
pub struct Change {
    pub path: PathBuf,
    pub before: u64,
    pub after: u64,
    pub delta: i64,
    pub id: usize,
}
#[derive(Serialize, Default)]
pub struct Growth {
    pub current: u64,
    pub previous: Option<u64>,
    pub free: u64,
    pub old_free: Option<u64>,
    pub tracked: usize,
    pub omitted: usize,
    pub partial: bool,
    pub changes: Vec<Change>,
}
fn location() -> Result<PathBuf, String> {
    Ok(crate::protection::Rules::config()?.with_file_name("disk-history.json"))
}
fn load(path: &Path) -> Result<Vec<Snapshot>, String> {
    let file = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
        _ => return Err(UNAVAILABLE.into()),
    };
    if !file.is_file() || file.len() > MAX_SIZE as u64 || !valid(path) {
        return Err(UNAVAILABLE.into());
    }
    serde_json::from_slice(&fs::read(path).map_err(|_| UNAVAILABLE)?)
        .map_err(|_| UNAVAILABLE.into())
}
fn write(path: &Path, mut snapshots: Vec<Snapshot>) -> Result<(), String> {
    let parent = path.parent().ok_or(SAVE)?;
    if !parent.exists() {
        fs::create_dir_all(parent).map_err(|_| SAVE)?
    }
    if !valid(parent) {
        return Err(SAVE.into());
    }
    snapshots.truncate(20);
    let mut bytes = serde_json::to_vec(&snapshots).map_err(|_| SAVE)?;
    while bytes.len() > MAX_SIZE && snapshots.len() > 2 {
        snapshots.pop();
        bytes = serde_json::to_vec(&snapshots).map_err(|_| SAVE)?;
    }
    if bytes.len() > MAX_SIZE {
        return Err(SAVE.into());
    }
    let temp = parent.join(format!("snapshot-{}.tmp", now()));
    let mut f = fs::File::create_new(&temp).map_err(|_| SAVE)?;
    f.write_all(&bytes)
        .and_then(|_| f.sync_all())
        .map_err(|_| SAVE)?;
    drop(f);
    fs::rename(&temp, path).map_err(|_| SAVE.into())
}
pub fn clear() -> Result<(), String> {
    let p = location()?;
    if matches!(p.try_exists(), Ok(false)) {
        return Ok(());
    }
    if !valid(&p) {
        return Err(UNAVAILABLE.into());
    }
    fs::remove_file(p).map_err(|_| SAVE.into())
}
impl Tree {
    pub fn growth(&self, token: &str, save: bool) -> Result<Growth, String> {
        self.directory(token, 0)?;
        self.attached()?;
        self.growth_at(&location()?, save)
    }
    fn growth_at(&self, db: &Path, save: bool) -> Result<Growth, String> {
        let source = self
            .source
            .as_ref()
            .map(|s| s.id.clone())
            .unwrap_or_else(|| self.root.display().to_string());
        let mut history = load(db)?;
        let mut series = history.iter().filter(|v| v.source == source);
        let last = series.next();
        let same = last.is_some_and(|v| v.token == self.token);
        let previous = if same { series.next() } else { last };
        let free = self.source.as_ref().map_or(0, |s| s.free);
        let current = if same {
            last.unwrap().time
        } else {
            now() / 1_000_000
        };
        let mut result = Growth {
            current,
            previous: previous.map(|s| s.time),
            free,
            old_free: previous.map(|s| s.free),
            ..Default::default()
        };
        let mut entries = Vec::new();
        // Keep all direct-child folders in the comparison where possible.
        for (id, n) in self.nodes.iter().enumerate() {
            let Some(children) = n.children.as_ref() else {
                continue;
            };
            if n.deleted {
                continue;
            }
            if n.skipped != 0 {
                result.omitted += 1;
                continue;
            }
            let bytes = children
                .iter()
                .filter(|&&i| self.nodes[i].children.is_none() && !self.nodes[i].deleted)
                .map(|&i| self.nodes[i].bytes)
                .sum::<u64>();
            entries.push((id, bytes))
        }
        entries.sort_unstable_by_key(|&(id, bytes)| {
            (self.nodes[id].parent != 0, std::cmp::Reverse(bytes), id)
        });
        result.omitted += entries.len().saturating_sub(CAP);
        let mut snap = Snapshot {
            source: source.clone(),
            token: self.token.clone(),
            time: current,
            free,
            partial: result.omitted > 0,
            ..Default::default()
        };
        for (id, after) in entries.into_iter().take(CAP) {
            let path = self.path_of(id);
            if path.to_string_lossy().len() > 1024 || self.rules.covers(&path) {
                result.omitted += 1;
                snap.partial = true;
                continue;
            }
            if let Some(old) = previous {
                let baseline = old
                    .folders
                    .get(&path)
                    .copied()
                    .or_else(|| (!old.partial).then_some(0));
                if let Some(before) = baseline.filter(|n| *n != after) {
                    let delta = (i128::from(after) - i128::from(before))
                        .clamp(i64::MIN as i128, i64::MAX as i128)
                        as i64;
                    result.changes.push(Change {
                        path: path.clone(),
                        before,
                        after,
                        delta,
                        id,
                    })
                }
            }
            snap.folders.insert(path, after);
        }
        result.tracked = snap.folders.len();
        result.partial = snap.partial || previous.is_some_and(|s| s.partial);
        result
            .changes
            .sort_by_key(|c| std::cmp::Reverse(c.delta.unsigned_abs()));
        result.changes.truncate(100);
        if save && !same {
            let mut retained = 0;
            history.retain(|v| {
                if v.source == source {
                    retained += 1;
                    retained <= 1
                } else {
                    true
                }
            });
            history.insert(0, snap);
            write(db, history)?;
        }
        Ok(result)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;
    #[test]
    fn growth_does_not_count_parent_twice_or_mix_roots() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let root = base.join("selected");
        fs::create_dir_all(root.join("a/b")).unwrap();
        let file = root.join("a/b/private-filename");
        fs::write(&file, b"12345").unwrap();
        let scan = |p: &Path| Tree::scan(p, &AtomicBool::new(false), |_, _| {}).unwrap();
        let db = base.join("history.json");
        let before = scan(&root);
        assert!(before.growth_at(&db, false).unwrap().previous.is_none());
        assert!(!db.exists());
        before.growth_at(&db, true).unwrap();
        assert!(!fs::read_to_string(&db)
            .unwrap()
            .contains("private-filename"));
        fs::write(&file, b"123456789").unwrap();
        let after = scan(&root);
        let result = after.growth_at(&db, true).unwrap();
        assert_eq!(result.changes.len(), 1);
        assert_eq!(result.changes[0].delta, 4);
        assert!(result.changes[0].path.ends_with("a/b"));
        assert_eq!(after.growth_at(&db, true).unwrap().changes.len(), 1);
        let different = scan(&root.join("a"));
        assert!(different.growth_at(&db, false).unwrap().previous.is_none())
    }
    #[test]
    fn partial_snapshot_never_invents_growth_for_unknown_paths() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let root = base.join("docs");
        fs::create_dir_all(root.join("not-checked")).unwrap();
        fs::write(root.join("not-checked/test"), "contents").unwrap();
        let db = base.join("snapshots.json");
        let tree = Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
        write(
            &db,
            vec![Snapshot {
                source: root.display().to_string(),
                partial: true,
                ..Default::default()
            }],
        )
        .unwrap();
        let report = tree.growth_at(&db, false).unwrap();
        assert!(report.partial && report.changes.is_empty())
    }
}
