use super::{Path, PathBuf, Row, Tree};
use serde::Serialize;

#[derive(Default, Serialize)]
pub struct Level {
    pub rows: Vec<Row>,
    pub skipped: usize,
    pub limited: bool,
}
#[derive(Default, Serialize)]
pub struct Space {
    pub allocated: u64,
    pub logical: u64,
    pub eligible: u64,
    pub checked: usize,
    pub partial: bool,
    pub cleanup_known: bool,
}
impl Tree {
    // Selection comes only from the direct children of the current level.
    // Paging never changes the eligible set, nor is a ticket issued here.
    pub fn level(&self, token: &str, id: usize, query: &str) -> Result<Level, String> {
        self.level_for(token, id, query, &self.rules)
    }
    pub fn level_for(
        &self,
        token: &str,
        id: usize,
        query: &str,
        rules: &crate::protection::Rules,
    ) -> Result<Level, String> {
        self.directory(token, id)?;
        self.attached()?;
        let children = self.nodes[id].children.as_ref().ok_or("Это не папка")?;
        let q = query.trim().to_lowercase();
        let mut result = Level::default();
        for &child in children.iter() {
            let node = &self.nodes[child];
            if node.deleted || (!q.is_empty() && !node.name.to_lowercase().contains(&q)) {
                continue;
            }
            let row = self.row(child, rules);
            if row.blocked.is_some() {
                result.skipped += 1;
                continue;
            }
            if result.rows.len() >= 10_000 {
                result.limited = true;
                break;
            }
            result.rows.push(row)
        }
        Ok(result)
    }
    pub fn revealed_file(&self, token: &str, id: usize) -> Option<PathBuf> {
        self.directory(token, id).ok()?;
        self.nodes[id].children.is_none().then(|| self.path_of(id))
    }
    pub fn reveal(&self, token: &str, id: usize) -> Result<PathBuf, String> {
        let dir = self.directory(token, id)?;
        self.attached()?;
        if id != 0 {
            let p = self.path_of(id);
            let n = &self.nodes[id];
            if self.rules.covers(&p)
                || !crate::valid(&p)
                || !std::fs::symlink_metadata(&p).is_ok_and(|m| {
                    n.created == m.created().ok()
                        && if n.children.is_some() {
                            m.is_dir()
                        } else {
                            m.is_file() && m.len() == n.bytes && crate::stamp(&m) == n.modified
                        }
                })
            {
                return Err("Карта изменилась. Повторите анализ.".into());
            }
        }
        Ok(dir)
    }
    pub fn usage(
        &self,
        token: &str,
        ids: &[usize],
        candidates: Option<&[crate::Item]>,
        rules: &crate::protection::Rules,
    ) -> Result<Space, String> {
        self.usage_for(
            token,
            ids,
            candidates,
            rules,
            &self.rules,
            &super::ReadJob::default(),
        )
    }
    pub fn usage_for(
        &self,
        token: &str,
        ids: &[usize],
        candidates: Option<&[crate::Item]>,
        rules: &crate::protection::Rules,
        space_rules: &crate::protection::Rules,
        job: &super::ReadJob,
    ) -> Result<Space, String> {
        job.check()?;
        self.directory(token, 0)?;
        self.attached()?;
        let roots = if ids.is_empty() {
            vec![]
        } else {
            self.targets(ids)?
        };
        let mut report = Space {
            cleanup_known: candidates.is_some(),
            ..Default::default()
        };
        let mut pending = Vec::new();
        let paths = roots
            .iter()
            .map(|&id| self.path_of(id))
            .collect::<std::collections::HashSet<_>>();
        for id in roots {
            report.logical = report.logical.saturating_add(self.nodes[id].bytes);
            pending.push(id)
        }
        let mut visited = 0;
        while let Some(id) = pending.pop() {
            job.check()?;
            visited += 1;
            if visited > 100_000 {
                report.partial = true;
                break;
            }
            let node = &self.nodes[id];
            if node.skipped != 0 || space_rules.covers(&self.path_of(id)) {
                report.partial = true;
                continue;
            }
            if let Some(children) = &node.children {
                pending.extend(children.iter().copied());
                continue;
            }
            let p = self.path_of(id);
            if !same(&p, node.bytes, node.modified) {
                report.partial = true;
                continue;
            }
            if let Some(bytes) = crate::volumes::allocated(&p) {
                report.allocated = report.allocated.saturating_add(bytes);
                report.checked += 1
            } else {
                report.partial = true
            }
        }
        for f in candidates.unwrap_or_default() {
            job.check()?;
            if crate::personal(&f.kind)
                || f.kind == "cloud"
                || f.locked
                || !f.path.starts_with(&self.root)
                || rules.covers_kind(&f.kind, &f.path)
                || f.path.ancestors().any(|a| paths.contains(a))
            {
                continue;
            }
            if !crate::snapshot_valid(f) {
                report.partial = true;
                continue;
            }
            if let Some(bytes) = crate::volumes::allocated(&f.path) {
                report.eligible = report.eligible.saturating_add(bytes)
            } else {
                report.partial = true
            }
        }
        job.check()?;
        Ok(report)
    }
}
fn same(path: &Path, len: u64, modified: Option<u64>) -> bool {
    crate::valid(path)
        && std::fs::symlink_metadata(path)
            .is_ok_and(|m| m.is_file() && m.len() == len && crate::stamp(&m) == modified)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, sync::atomic::AtomicBool};
    #[test]
    fn selection_ignores_pagination_and_new_exclusions() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().canonicalize().unwrap();
        for i in 0..151 {
            fs::write(dir.join(format!("file{i:03}.txt")), b"size").unwrap()
        }
        fs::create_dir(dir.join("Windows")).unwrap();
        let mut t = Tree::scan(&dir, &AtomicBool::new(false), |_, _| {}).unwrap();
        let token = t.home().token;
        assert_eq!(t.level(&token, 0, "").unwrap().rows.len(), 151);
        let mut rules = crate::protection::Rules::default();
        rules
            .add(
                &dir.join("test-rules"),
                crate::protection::Rule::path(&dir.join("file150.txt"), true).unwrap(),
            )
            .unwrap();
        t.rules(rules);
        let level = t.level(&token, 0, ".txt").unwrap();
        assert_eq!(level.rows.len(), 150);
        assert_eq!(level.skipped, 1);
        assert_eq!(t.level(&token, 0, "file00").unwrap().rows.len(), 10);
        assert!(level.rows.iter().all(|r| r.id != 0));
        let ids = level.rows.iter().map(|r| r.id).collect::<Vec<_>>();
        let usage = t.usage(&token, &ids, None, &Default::default()).unwrap();
        assert_eq!(usage.logical, 600);
        assert!(!usage.cleanup_known);
        let row = &level.rows[0];
        assert!(t.reveal(&token, row.id).is_ok());
        fs::write(dir.join(&row.name), b"replaced").unwrap();
        assert!(t.reveal(&token, row.id).is_err());
        assert!(t.level("expired", 0, "").is_err())
    }
}
