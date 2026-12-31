//! Reconcile just the selected branches before displaying a fresh review.
//! An existing confirmation is never adjusted or executed by this path.
use super::{
    delete::{CHANGED, STALE},
    Confirmation, Node, Phase, Progress, ReadJob, Tree,
};
use crate::{protection::Rules, stamp, valid};
use serde::Serialize;
use std::{
    collections::{BTreeSet, HashMap},
    fs, io,
    path::Path,
    sync::RwLock,
};

#[derive(Default, Serialize)]
pub struct Changes {
    pub added: usize,
    pub changed: usize,
    pub removed: usize,
    pub examples: Vec<String>,
    pub root: Option<Box<super::Page>>,
    pub parent: Option<Box<super::Page>>,
}
impl Changes {
    fn record(&mut self, added: bool, path: &Path) {
        if added {
            self.added += 1
        } else {
            self.changed += 1
        }
        if self.examples.len() < 3 {
            self.examples.push(path.display().to_string());
        }
    }
}

pub(super) fn protected(path: &Path) -> String {
    format!(
        "Объект защищён или доступен только для чтения.\n{}",
        path.display()
    )
}

pub(super) fn io_error(error: io::Error, path: &Path) -> String {
    let reason = match error.kind() {
        io::ErrorKind::NotFound => return CHANGED.into(),
        io::ErrorKind::PermissionDenied => "Нет доступа к объекту.",
        _ => "Не удалось прочитать свойства объекта.",
    };
    format!("{reason}\n{}", path.display())
}

fn readable(path: &Path, meta: &fs::Metadata) -> Result<(), String> {
    if super::skip(meta) || Node::protected_metadata(meta) {
        return Err(protected(path));
    }
    if meta.is_file() && stamp(meta).is_none() {
        return Err(format!(
            "Не удалось прочитать дату изменения файла.\n{}",
            path.display()
        ));
    }
    Ok(())
}

fn inspect(path: &Path) -> Result<fs::Metadata, String> {
    if !path.parent().is_some_and(valid) {
        return Err(format!(
            "Не удалось проверить путь к объекту.\n{}",
            path.display()
        ));
    }
    let meta = fs::symlink_metadata(path).map_err(|e| {
        if e.kind() == io::ErrorKind::NotFound {
            format!("Объект больше не найден.\n{}", path.display())
        } else {
            io_error(e, path)
        }
    })?;
    readable(path, &meta)?;
    Ok(meta)
}

// New nodes always get fresh IDs. A deleted ID is never reassigned to
// a different name. Retain the IDs of all matching paths, including the
// current view, its history and sibling selections.
struct Patch {
    revision: u64,
    next: usize,
    changed: Vec<(usize, Node)>,
    removed: Vec<usize>,
    folders: BTreeSet<usize>,
    summary: Changes,
}
impl Patch {
    fn read(
        tree: &Tree,
        requested: &[usize],
        rules: &Rules,
        job: &ReadJob,
        report: &mut impl FnMut(Progress),
    ) -> Result<Self, String> {
        job.check()?;
        let mut sample = Progress {
            phase: Phase::Updating,
            done: 0,
            total: 0,
        };
        report(sample);
        if let Some(source) = &tree.source {
            source.writable()?;
        }
        let mut patch = Self {
            revision: tree.revision,
            next: tree.nodes.len(),
            changed: vec![],
            removed: vec![],
            folders: BTreeSet::new(),
            summary: Changes::default(),
        };
        let mut pending = Vec::new();
        for id in tree.targets(requested)? {
            job.check()?;
            if let Some(reason) = tree.blocked(id, rules) {
                return Err(reason.into());
            }
            let node = &tree.nodes[id];
            patch.folders.extend(tree.ancestors(node.parent));
            pending.push((id, node.parent, tree.path_of(id), node.children.is_some()));
        }
        while let Some((id, parent, path, folder)) = pending.pop() {
            job.check()?;
            let meta = inspect(&path)?;
            if meta.is_dir() != folder {
                return Err(format!(
                    "По этому пути теперь другой тип объекта.\n{}",
                    path.display()
                ));
            }
            let mut node = patch.node(tree, id, parent, &path, &meta)?;
            if let Some(children) = node.children.as_mut() {
                patch.folders.insert(id);
                let mut expected = HashMap::new();
                if let Some(old) = tree.nodes.get(id).and_then(|n| n.children.as_ref()) {
                    for &child in old.iter() {
                        job.check()?;
                        expected.insert(tree.nodes[child].name.as_ref(), child);
                    }
                }
                for entry in fs::read_dir(&path).map_err(|e| io_error(e, &path))? {
                    job.check()?;
                    let entry = entry.map_err(|e| io_error(e, &path))?;
                    let child_path = entry.path();
                    let name = entry.file_name();
                    let name = name
                        .to_str()
                        .ok_or("Внутри есть непросмотренные объекты. Удаление недоступно.")?;
                    let meta = entry.metadata().map_err(|e| io_error(e, &child_path))?;
                    readable(&child_path, &meta)?;
                    let child = match expected.remove(name) {
                        Some(old) if tree.nodes[old].children.is_some() == meta.is_dir() => old,
                        old => {
                            if let Some(old) = old {
                                patch.remove(tree, old, job)?;
                            }
                            let next = patch.next;
                            patch.next += 1;
                            next
                        }
                    };
                    children.push(child);
                    if meta.is_dir() {
                        pending.push((child, id, child_path, true));
                    } else {
                        // Most files are unchanged. Keep their existing names
                        // and metadata even when a sibling was added.
                        if child >= tree.nodes.len() || tree.verify_metadata(child, &meta).is_err()
                        {
                            let file = patch.node(tree, child, id, &child_path, &meta)?;
                            patch.changed.push((child, file));
                        }
                        sample.done += 1;
                        report(sample);
                    }
                }
                for old in expected.into_values() {
                    patch.remove(tree, old, job)?;
                }
            }
            patch.changed.push((id, node));
            sample.done += 1;
            report(sample);
        }
        job.check()?;
        if let Some(source) = &tree.source {
            source.writable()?;
        }
        Ok(patch)
    }

    fn node(
        &mut self,
        tree: &Tree,
        id: usize,
        parent: usize,
        path: &Path,
        meta: &fs::Metadata,
    ) -> Result<Node, String> {
        if let Some(reason) = tree.policy.check(tree.policy_root(), path) {
            return Err(reason.into());
        }
        let name = path.file_name().and_then(|n| n.to_str()).ok_or(STALE)?;
        let node = Node {
            parent,
            name: name.into(),
            created: meta.created().ok(),
            modified: stamp(meta),
            children: meta.is_dir().then(Box::default),
            files: u64::from(meta.is_file()),
            bytes: if meta.is_file() { meta.len() } else { 0 },
            ..Default::default()
        };
        let old = tree.nodes.get(id);
        if old.is_none_or(|n| {
            n.created != node.created
                || n.protected
                || (meta.is_file() && (n.bytes != node.bytes || n.modified != node.modified))
        }) {
            self.summary.record(old.is_none(), path);
        }
        Ok(node)
    }

    fn remove(&mut self, tree: &Tree, id: usize, job: &ReadJob) -> Result<(), String> {
        let mut start = self.removed.len();
        self.removed.push(id);
        while start < self.removed.len() {
            job.check()?;
            if let Some(ids) = &tree.nodes[self.removed[start]].children {
                self.removed.extend_from_slice(ids);
            }
            start += 1;
            self.summary.removed += 1;
        }
        Ok(())
    }

    fn apply(self, tree: &mut Tree, token: &str, job: &ReadJob) -> Result<Changes, String> {
        job.check()?;
        if tree.token != token || tree.revision != self.revision {
            return Err(STALE.into());
        }
        *tree.confirmation.get_mut().map_err(|_| STALE)? = None;
        tree.nodes.resize_with(self.next, Node::default);
        for id in self.removed {
            tree.nodes[id] = Node {
                deleted: true,
                ..Default::default()
            };
        }
        for (id, node) in self.changed {
            tree.nodes[id] = node;
        }
        for folder in self.folders.into_iter().rev() {
            tree.recount(folder);
        }
        tree.revision += 1;
        Ok(self.summary)
    }
}

pub fn review_selection(
    map: &RwLock<Option<Tree>>,
    token: &str,
    requested: &[usize],
    view: Option<usize>,
    rules: &Rules,
    job: ReadJob,
    mut report: impl FnMut(Progress),
) -> Result<Confirmation, String> {
    let (patch, trail) = {
        let guard = map.read().map_err(|_| STALE)?;
        let tree = guard.as_ref().ok_or(STALE)?;
        match tree.review(token, requested, view, rules, job.clone(), &mut report) {
            Err(e) if e == CHANGED => {
                let parent = view.unwrap_or(tree.nodes[requested[0]].parent);
                (
                    Patch::read(tree, requested, rules, &job, &mut report)?,
                    tree.ancestors(parent),
                )
            }
            result => return result,
        }
    };
    // Only the in-memory commit needs an exclusive lock. Both passes that
    // touch the filesystem are cancellable and leave navigation available.
    let mut changes = {
        let mut guard = map.write().map_err(|_| STALE)?;
        patch.apply(guard.as_mut().ok_or(STALE)?, token, &job)?
    };
    let guard = map.read().map_err(|_| STALE)?;
    let tree = guard.as_ref().ok_or(STALE)?;
    let parent = trail
        .into_iter()
        .rev()
        .find(|&id| !tree.nodes[id].deleted)
        .ok_or(STALE)?;
    let mut result = tree.review(token, requested, Some(parent), rules, job, &mut report)
        .map_err(|error| {
            if error == CHANGED {
                "Содержимое продолжает меняться. Закройте программу, которая использует эти файлы, и повторите проверку.".to_string()
            } else {
                error
            }
        })?;
    changes.root = Some(Box::new(tree.page_for(token, 0, "", 0, rules)?));
    changes.parent = Some(Box::new(tree.page_for(token, parent, "", 0, rules)?));
    result.changes = Some(changes);
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::disk::Reads;
    use std::{path::PathBuf, sync::atomic::AtomicBool};

    struct Fixture {
        _temp: tempfile::TempDir,
        dir: PathBuf,
        token: String,
        map: RwLock<Option<Tree>>,
        project: usize,
        parent: usize,
        keep: usize,
    }
    impl Fixture {
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let root = temp.path().canonicalize().unwrap();
            let dir = root.join("Sandbox/Users/User/Downloads/Project");
            fs::create_dir_all(dir.join("nested")).unwrap();
            fs::write(dir.join("nested/a.txt"), b"abc").unwrap();
            fs::write(dir.join("old.txt"), b"12").unwrap();
            fs::write(root.join("keep.txt"), b"keep").unwrap();
            let tree = Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
            let token = tree.token.clone();
            let project = tree.find(&token, "Project", 0).unwrap().rows[0].item.id;
            let keep = tree.find(&token, "keep", 0).unwrap().rows[0].item.id;
            Self {
                _temp: temp,
                dir,
                token,
                project,
                keep,
                parent: tree.nodes[project].parent,
                map: RwLock::new(Some(tree)),
            }
        }
        fn review(&self) -> Result<Confirmation, String> {
            review_selection(
                &self.map,
                &self.token,
                &[self.project],
                None,
                &Rules::default(),
                ReadJob::default(),
                |_| {},
            )
        }
        fn delete(&self, ticket: &str) -> Result<super::super::Deleted, String> {
            self.map
                .write()
                .unwrap()
                .as_mut()
                .unwrap()
                .delete(&self.token, ticket)
        }
    }

    #[test]
    fn rescanning_restores_the_deepest_surviving_folder_only_on_the_same_source() {
        let f = Fixture::new();
        let guard = f.map.read().unwrap();
        let old = guard.as_ref().unwrap();
        let scan = |p: &Path| Tree::scan(p, &AtomicBool::new(false), |_, _| {}).unwrap();
        let fresh = scan(&old.root);
        assert_eq!(
            fresh
                .resume_from(old, &f.token, f.project)
                .unwrap()
                .current
                .name,
            "Project"
        );
        assert!(fresh.resume_from(old, "invalid", f.project).is_none());
        assert!(scan(&f.dir).resume_from(old, &f.token, f.project).is_none());
        fs::rename(&f.dir, f.dir.with_file_name("Moved")).unwrap();
        let next = scan(&old.root);
        assert_eq!(
            next.resume_from(old, &f.token, f.project)
                .unwrap()
                .current
                .name,
            "Downloads"
        );
    }

    #[test]
    fn directory_timestamp_alone_does_not_invalidate_matching_contents() {
        let f = Fixture::new();
        {
            let mut map = f.map.write().unwrap();
            let tree = map.as_mut().unwrap();
            tree.nodes[f.project].modified = None;
        }
        let preview = f.review().unwrap();
        assert!(preview.changes.is_none());
        let done = f.delete(&preview.ticket).unwrap();
        assert_eq!(done.parent.current.id, f.parent);
        assert!(done.error.is_none());
        assert!(!f.dir.exists());
    }

    #[test]
    fn refreshes_only_selected_subtree_and_retains_location_and_ids() {
        let f = Fixture::new();
        let root = f.dir.ancestors().nth(5).unwrap();
        let old = f
            .map
            .read()
            .unwrap()
            .as_ref()
            .unwrap()
            .find(&f.token, "old.txt", 0)
            .unwrap()
            .rows[0]
            .item
            .id;
        fs::remove_file(f.dir.join("old.txt")).unwrap();
        fs::write(f.dir.join("nested/a.txt"), b"abcdef").unwrap();
        fs::create_dir_all(f.dir.join("новая/folder")).unwrap();
        fs::write(f.dir.join("новая/folder/new.txt"), b"xyz").unwrap();
        fs::write(root.join("unrelated.txt"), b"untouched").unwrap();
        let review = f.review().unwrap();
        let changes = review.changes.unwrap();
        assert_eq!((changes.added, changes.removed, changes.changed), (3, 1, 1));
        assert_eq!(
            (
                review.item.id,
                review.item.files,
                review.folders,
                review.item.bytes
            ),
            (f.project, 2, 4, 9)
        );
        {
            let map = f.map.read().unwrap();
            let tree = map.as_ref().unwrap();
            assert!(tree.directory(&f.token, old).is_err());
            assert_eq!(tree.find(&f.token, "unrelated", 0).unwrap().total, 0);
            assert_eq!(
                tree.find(&f.token, "keep", 0).unwrap().rows[0].item.id,
                f.keep
            );
            assert_eq!(tree.home().current.bytes, 13);
            assert_eq!(
                tree.page(&f.token, f.parent, "", 0).unwrap().current.bytes,
                9
            );
            assert!(tree.page(&f.token, f.project, "", 0).is_ok());
        }
        assert!(f.dir.join("новая/folder/new.txt").exists());
        let done = f.delete(&review.ticket).unwrap();
        assert!(done.error.is_none());
        assert_eq!(
            (done.files, done.folders, done.parent.current.id),
            (2, 4, f.parent)
        );
        assert_eq!(done.parent.current.name, "Downloads");
        assert!(
            root.join("unrelated.txt").exists()
                && root.join("keep.txt").exists()
                && !f.dir.exists()
        );
    }

    #[test]
    fn repeated_changes_stop_after_one_local_refresh_without_issuing_a_ticket() {
        let f = Fixture::new();
        fs::write(f.dir.join("first.txt"), "added").unwrap();
        let mut passes = 0;
        let result = review_selection(
            &f.map,
            &f.token,
            &[f.project],
            None,
            &Rules::default(),
            ReadJob::default(),
            |event| {
                if event.phase == Phase::Review && event.done == 0 {
                    passes += 1;
                    if passes == 2 {
                        fs::write(f.dir.join("second.txt"), "new").unwrap();
                    }
                }
            },
        );
        assert!(result.err().unwrap().contains("продолжает меняться"));
        assert_eq!(passes, 2);
        let guard = f.map.read().unwrap();
        assert!(guard
            .as_ref()
            .unwrap()
            .confirmation
            .lock()
            .unwrap()
            .is_none());
        assert!(f.dir.join("first.txt").is_file() && f.dir.join("second.txt").is_file());
    }

    #[test]
    fn new_file_after_confirmation_requires_new_ticket_for_entire_batch() {
        let f = Fixture::new();
        let check = || {
            review_selection(
                &f.map,
                &f.token,
                &[f.project, f.keep],
                Some(f.parent),
                &Rules::default(),
                ReadJob::default(),
                |_| {},
            )
        };
        let before = check().unwrap();
        fs::write(f.dir.join("later.txt"), "new").unwrap();
        assert!(f.delete(&before.ticket).is_err());
        let after = check().unwrap();
        assert_eq!(after.changes.unwrap().added, 1);
        assert_ne!(before.ticket, after.ticket);
        assert!(f.dir.join("later.txt").exists() && f.dir.join("old.txt").exists());
        assert!(f.dir.ancestors().nth(5).unwrap().join("keep.txt").is_file());
        assert_eq!(f.delete(&after.ticket).unwrap().files, 4);
    }

    #[test]
    fn cancellation_and_protections_leave_stale_map_unmodified() {
        let f = Fixture::new();
        let new = f.dir.join("private.txt");
        fs::write(&new, "keep").unwrap();
        let reads = Reads::default();
        let request = reads.begin();
        let res = review_selection(
            &f.map,
            &f.token,
            &[f.project],
            None,
            &Rules::default(),
            reads.claim(request).unwrap(),
            |e| {
                if e.phase == Phase::Updating && e.done > 0 {
                    reads.cancel(request);
                }
            },
        );
        assert!(res.is_err());
        assert_eq!(f.map.read().unwrap().as_ref().unwrap().revision, 0);
        let mut rules = Rules::default();
        rules
            .add(
                &f.dir.join("cfg.json"),
                crate::protection::Rule::path(&new, true).unwrap(),
            )
            .unwrap();
        assert!(review_selection(
            &f.map,
            &f.token,
            &[f.project],
            None,
            &rules,
            ReadJob::default(),
            |_| {}
        )
        .is_err());
        let perms = fs::metadata(&new).unwrap().permissions();
        let mut ro = perms.clone();
        ro.set_readonly(true);
        fs::set_permissions(&new, ro).unwrap();
        let reason = f.review().err().unwrap();
        fs::set_permissions(&new, perms).unwrap();
        assert!(
            reason.contains("private.txt") && !reason.contains("анализ диска"),
            "{reason}"
        );
        assert_eq!(fs::read(new).unwrap(), b"keep");
        assert_eq!(f.map.read().unwrap().as_ref().unwrap().revision, 0);
    }

    #[cfg(unix)]
    #[test]
    fn new_symlink_is_not_followed_during_local_refresh() {
        let f = Fixture::new();
        let keep = f.dir.ancestors().nth(5).unwrap().join("keep.txt");
        std::os::unix::fs::symlink(&keep, f.dir.join("alias")).unwrap();
        assert!(f.review().is_err());
        assert_eq!(fs::read(keep).unwrap(), b"keep");
        assert_eq!(f.map.read().unwrap().as_ref().unwrap().revision, 0);
    }
}
