// The frontend can request an item from the current scan, never supply a path.
// No recursive delete API: visit only the exact entries already reviewed.
use super::{fs, now, Node, Page, Path, PathBuf, Row, Tree};
use super::{Phase, Progress, ReadJob};
use crate::protection::Rules;
use crate::{delete_file, ordinary, stamp, valid};
use serde::Serialize;
use std::collections::HashMap;

pub(super) struct Ticket {
    key: String,
    roots: Vec<usize>,
    view: usize,
    job: ReadJob,
}

pub(super) const CHANGED: &str = "Содержимое изменилось. Проверьте выбор ещё раз.";
pub(super) const STALE: &str = "Карта устарела. Повторите анализ диска.";
const BLOCKED: &str = "Системная или служебная папка. Удаление недоступно.";

#[derive(Serialize)]
pub struct Target {
    pub item: Row,
    pub path: String,
}
#[derive(Serialize)]
pub struct Confirmation {
    pub entries: Vec<Target>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changes: Option<super::Changes>,
    pub ticket: String,
    pub allocated: Option<u64>,
    pub path: String,
    pub item: Row,
    pub folders: usize,
}
#[derive(Serialize)]
pub struct Deleted {
    pub before: Option<u64>,
    pub after: Option<u64>,
    pub root: Page,
    pub parent: Page,
    pub files: u64,
    pub bytes: u64,
    pub folders: usize,
    pub error: Option<String>,
    pub failed_path: Option<String>,
    pub remaining: Vec<usize>,
}

fn write_error(error: std::io::Error) -> String {
    #[cfg(windows)]
    if matches!(error.raw_os_error(), Some(32 | 33)) {
        return "Объект занят. Закройте программу, которая его использует, и повторите попытку."
            .into();
    }
    match error.kind() {
        std::io::ErrorKind::DirectoryNotEmpty => {
            "Папка не пуста. Проверьте её содержимое ещё раз.".into()
        }
        std::io::ErrorKind::PermissionDenied => {
            "Доступ запрещён. Проверьте права на удаление.".into()
        }
        std::io::ErrorKind::NotFound => CHANGED.into(),
        _ => error.to_string(),
    }
}

fn folded(p: &Path) -> PathBuf {
    crate::protection::normalized(p)
}

pub(crate) struct Policy {
    protected: Vec<PathBuf>,
    libraries: Vec<PathBuf>,
    profile: Option<PathBuf>,
    running: Option<PathBuf>,
}
impl Policy {
    pub(crate) fn new() -> Self {
        let profile = dirs::home_dir().map(|p| folded(&p));
        let libraries = [
            dirs::desktop_dir(),
            dirs::document_dir(),
            dirs::download_dir(),
            dirs::picture_dir(),
            dirs::audio_dir(),
            dirs::video_dir(),
        ]
        .into_iter()
        .flatten()
        .map(|p| folded(&p))
        .collect();
        let mut protected: Vec<_> = [
            "SystemRoot",
            "ProgramFiles",
            "ProgramFiles(x86)",
            "ProgramData",
            "OneDrive",
            "OneDriveConsumer",
            "OneDriveCommercial",
        ]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(|p| folded(Path::new(&p)))
        .filter(|p| p.is_absolute() && p.parent().is_some())
        .collect();
        for p in [dirs::data_local_dir(), dirs::data_dir()]
            .into_iter()
            .flatten()
        {
            for folder in [
                "Microsoft",
                "Packages",
                "CleanMyWindows.vault",
                "CleanMyWindows",
                "app.cleanmywindows.desktop",
            ] {
                protected.push(folded(&p.join(folder)))
            }
        }
        Self {
            protected,
            libraries,
            profile,
            running: std::env::current_exe().ok().map(|p| folded(&p)),
        }
    }
    pub(crate) fn check(&self, root: &Path, path: &Path) -> Option<&'static str> {
        let Ok(rel) = path.strip_prefix(root) else {
            return Some(BLOCKED);
        };
        let Some(top) = rel.iter().next() else {
            return Some("Нельзя удалить корень диска.");
        };
        let top = top.to_string_lossy().to_lowercase();
        if top.starts_with('$')
            || matches!(
                top.as_str(),
                "windows"
                    | "windows.old"
                    | "program files"
                    | "program files (x86)"
                    | "programdata"
                    | "system volume information"
                    | "recovery"
                    | "boot"
                    | "efi"
                    | "perflogs"
                    | "documents and settings"
                    | "pagefile.sys"
                    | "swapfile.sys"
                    | "hiberfil.sys"
                    | "bootmgr"
                    | "config.sys"
                    | "msocache"
                    | "system32"
                    | "windowsapps"
                    | "wpsystem"
                    | "config.msi"
            )
        {
            return Some(BLOCKED);
        }
        let path = folded(path);
        if top == "users"
            && !self
                .profile
                .as_ref()
                .is_some_and(|p| path.starts_with(p) && path != *p)
        {
            return Some("Профили Windows и данные других пользователей защищены.");
        }
        if self.profile.as_ref().is_some_and(|p| {
            p.starts_with(&path)
                || path == p.join("appdata")
                || path == p.join("appdata/local")
                || path == p.join("appdata/roaming")
                || path == p.join("appdata/locallow")
        }) || self.libraries.iter().any(|lib| lib.starts_with(&path))
            || self
                .running
                .as_ref()
                .is_some_and(|exe| exe.starts_with(&path))
            || self
                .protected
                .iter()
                .any(|p| path.starts_with(p) || p.starts_with(&path))
        {
            return Some(BLOCKED);
        }
        if rel.iter().any(|p| {
            p.to_string_lossy().contains([':', '/', '\\'])
                || p.to_string_lossy().ends_with([' ', '.'])
        }) {
            return Some(BLOCKED);
        }
        None
    }
}
impl Node {
    pub(super) fn protected_metadata(meta: &fs::Metadata) -> bool {
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 4 != 0 {
                return true;
            }
        }
        !ordinary(meta) || (meta.is_file() && meta.permissions().readonly())
    }
}
impl Tree {
    pub(super) fn path_of(&self, id: usize) -> PathBuf {
        let mut path = self.root.clone();
        for j in self.ancestors(id).into_iter().skip(1) {
            path.push(&*self.nodes[j].name);
        }
        path
    }
    pub(super) fn blocked(&self, id: usize, rules: &Rules) -> Option<&'static str> {
        let n = self.nodes.get(id)?;
        if id == 0 {
            return Some("Нельзя удалить корень диска.");
        }
        if n.deleted {
            return Some(STALE);
        }
        if let Some(reason) = self.source.as_ref().and_then(|s| s.inspect()) {
            return Some(reason);
        }
        let path = self.path_of(id);
        if rules.intersects(&path) {
            return Some(crate::protection::LOCKED);
        }
        if let Some(reason) = self.policy.check(self.policy_root(), &path) {
            return Some(reason);
        }
        if n.skipped != 0 {
            return Some("Внутри есть непросмотренные объекты. Удаление недоступно.");
        }
        if n.protected {
            return Some("Объект защищён или доступен только для чтения.");
        }
        None
    }
    pub(super) fn verify_metadata(&self, id: usize, meta: &fs::Metadata) -> Result<(), String> {
        let n = &self.nodes[id];
        if Node::protected_metadata(meta) || super::skip(meta) {
            return Err(super::refresh::protected(&self.path_of(id)));
        }
        // A directory's write time is not its identity. We check its
        // creation, type, names and every child, including empty folders.
        if n.deleted
            || n.protected
            || n.skipped != 0
            || n.children.is_some() != meta.is_dir()
            || n.created != meta.created().ok()
            || (meta.is_file()
                && (n.modified.is_none() || stamp(meta) != n.modified || n.bytes != meta.len()))
        {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    fn verify(&self, id: usize) -> Result<PathBuf, String> {
        let path = self.path_of(id);
        if !path.parent().is_some_and(valid) {
            return Err(CHANGED.into());
        }
        let meta = fs::symlink_metadata(&path).map_err(|e| super::refresh::io_error(e, &path))?;
        self.verify_metadata(id, &meta)?;
        Ok(path)
    }

    // Only the scanned IDs may enter a deletion plan. Flatten in memory so
    // we know the exact count (including empty folders) before any disk I/O.
    fn plan(&self, roots: &[usize], rules: &Rules, job: &ReadJob) -> Result<Vec<usize>, String> {
        let mut ids = roots.to_vec();
        for &id in roots {
            job.check()?;
            if let Some(reason) = self.blocked(id, rules) {
                return Err(reason.into());
            }
        }
        let mut i = 0;
        while i < ids.len() {
            job.check()?;
            if let Some(children) = &self.nodes[ids[i]].children {
                ids.extend_from_slice(children);
            }
            i += 1;
        }
        Ok(ids)
    }

    // Read each folder once. Windows already returns child attributes with
    // the directory listing. Match by exact name, never by order or count.
    // Re-open every directory before descending and revalidate the complete
    // ancestor chain immediately before each individual destructive write.
    fn check_plan(
        &self,
        ids: &[usize],
        roots: usize,
        phase: Phase,
        job: &ReadJob,
        report: &mut impl FnMut(Progress),
    ) -> Result<Option<u64>, String> {
        let mut progress = Progress {
            phase,
            done: 0,
            total: ids.len(),
        };
        report(progress);
        job.check()?;
        if let Some(s) = &self.source {
            s.writable()?;
        }
        // Physical allocation needs an extra handle per file. Keep this
        // optional estimate bounded. Full details remain available on demand.
        let files: u64 = ids[..roots].iter().map(|&id| self.nodes[id].files).sum();
        let mut allocated = (phase == Phase::Review && files <= 256).then_some(0_u64);
        let mut finish = |file: Option<&Path>| -> Result<(), String> {
            job.check()?;
            if let (Some(sum), Some(path)) = (allocated, file) {
                allocated = crate::volumes::allocated(path).and_then(|n| sum.checked_add(n));
            }
            progress.done += 1;
            report(progress);
            job.check()
        };
        let mut expected = HashMap::new();
        for (index, &id) in ids.iter().enumerate() {
            job.check()?;
            let children = &self.nodes[id].children;
            if children.is_none() && index >= roots {
                continue; // Files below a root were verified in the parent listing.
            }
            let path = self.verify(id)?;
            if let Some(reason) = self.policy.check(self.policy_root(), &path) {
                return Err(reason.into());
            }
            let Some(children) = children else {
                finish(Some(&path))?;
                continue;
            };
            for &child in children.iter() {
                job.check()?;
                if expected
                    .insert(self.nodes[child].name.as_ref(), child)
                    .is_some()
                {
                    return Err(CHANGED.into());
                }
            }
            job.check()?;
            for entry in fs::read_dir(&path).map_err(|e| super::refresh::io_error(e, &path))? {
                job.check()?;
                let entry = entry.map_err(|e| super::refresh::io_error(e, &path))?;
                let name = entry.file_name();
                let child = expected
                    .remove(name.to_str().ok_or(CHANGED)?)
                    .ok_or(CHANGED)?;
                if self.nodes[child].children.is_none() {
                    let meta = entry
                        .metadata()
                        .map_err(|e| super::refresh::io_error(e, &entry.path()))?;
                    self.verify_metadata(child, &meta)?;
                    let file = entry.path();
                    if let Some(reason) = self.policy.check(self.policy_root(), &file) {
                        return Err(reason.into());
                    }
                    finish(Some(&file))?;
                }
            }
            if !expected.is_empty() {
                return Err(CHANGED.into());
            }
            finish(None)?;
        }
        job.check()?;
        debug_assert_eq!(progress.done, progress.total);
        Ok(allocated)
    }

    pub fn prepare_delete(&mut self, token: &str, id: usize) -> Result<Confirmation, String> {
        let parent = self.nodes.get(id).ok_or(STALE)?.parent;
        self.prepare_many(token, &[id], parent)
    }

    pub(super) fn targets(&self, requested: &[usize]) -> Result<Vec<usize>, String> {
        if requested.is_empty() || requested.len() > 10000 {
            return Err("Выберите от 1 до 10 000 объектов".into());
        }
        let set = requested
            .iter()
            .copied()
            .collect::<std::collections::BTreeSet<_>>();
        let mut roots = Vec::new();
        for &id in &set {
            if id == 0 || self.nodes.get(id).is_none_or(|n| n.deleted) {
                return Err(STALE.into());
            }
            if self
                .ancestors(self.nodes[id].parent)
                .iter()
                .all(|i| !set.contains(i))
            {
                roots.push(id)
            }
        }
        Ok(roots)
    }
    pub fn prepare_many(
        &mut self,
        token: &str,
        requested: &[usize],
        view: usize,
    ) -> Result<Confirmation, String> {
        self.review(
            token,
            requested,
            Some(view),
            &self.rules,
            ReadJob::default(),
            |_| {},
        )
    }

    pub fn review(
        &self,
        token: &str,
        requested: &[usize],
        view: Option<usize>,
        rules: &Rules,
        job: ReadJob,
        mut report: impl FnMut(Progress),
    ) -> Result<Confirmation, String> {
        {
            let mut slot = self.confirmation.lock().map_err(|_| STALE)?;
            job.check()?;
            *slot = None;
        }
        let roots = self.targets(requested)?;
        let view = view.unwrap_or(self.nodes[roots[0]].parent);
        self.directory(token, view)?;
        if self.nodes[view].children.is_none() {
            return Err(STALE.into());
        }
        let ids = self.plan(&roots, rules, &job)?;
        let allocated = self.check_plan(&ids, roots.len(), Phase::Review, &job, &mut report)?;
        let mut entries = Vec::with_capacity(roots.len());
        for &id in &roots {
            job.check()?;
            entries.push(Target {
                item: self.row(id, rules),
                path: self.path_of(id).display().to_string(),
            });
        }
        let mut item = entries[0].item.clone();
        if roots.len() > 1 {
            item.files = entries.iter().map(|t| t.item.files).sum();
            item.bytes = entries.iter().map(|t| t.item.bytes).sum();
            item.folder = true;
        }
        let folders = ids.len() - item.files as usize;
        let ticket = now().to_string();
        {
            let mut slot = self.confirmation.lock().map_err(|_| STALE)?;
            job.check()?;
            *slot = Some(Ticket {
                key: ticket.clone(),
                roots,
                view,
                job,
            });
        }
        Ok(Confirmation {
            changes: None,
            allocated,
            ticket,
            path: entries[0].path.clone(),
            item,
            folders,
            entries,
        })
    }

    pub(super) fn recount(&mut self, id: usize) {
        let Some(mut children) = self.nodes[id].children.take() else {
            return;
        };
        children.retain(|&child| !self.nodes[child].deleted);
        children.sort_unstable_by_key(|&j| std::cmp::Reverse(self.nodes[j].bytes));
        self.nodes[id].bytes = children.iter().map(|&i| self.nodes[i].bytes).sum();
        self.nodes[id].files = children.iter().map(|&i| self.nodes[i].files).sum();
        self.nodes[id].children = Some(children);
    }
    fn refresh_branch(&mut self, id: usize) {
        self.recount(id);
        if id != 0 {
            self.nodes[id].modified = fs::symlink_metadata(self.path_of(id))
                .ok()
                .and_then(|m| stamp(&m))
        }
    }
    pub fn delete(&mut self, token: &str, ticket: &str) -> Result<Deleted, String> {
        self.delete_with_progress(token, ticket, |_| {})
    }

    pub fn delete_with_progress(
        &mut self,
        token: &str,
        ticket: &str,
        mut report: impl FnMut(Progress),
    ) -> Result<Deleted, String> {
        let Ticket {
            key,
            roots,
            view: mut parent,
            job,
        } = self
            .confirmation
            .get_mut()
            .map_err(|_| STALE)?
            .take()
            .ok_or(STALE)?;
        if self.token != token || ticket != key {
            return Err(STALE.into());
        }
        // Consume once, reapply current exclusions and recheck every branch
        // before any writes, even when the preview completed a moment ago.
        job.check()?;
        let ids = self.plan(&roots, &self.rules, &job)?;
        self.check_plan(&ids, roots.len(), Phase::Checking, &job, &mut report)?;
        let mut dirty = std::collections::BTreeSet::new();
        for &id in &roots {
            dirty.extend(self.ancestors(self.nodes[id].parent));
        }
        let before = crate::volumes::space(&self.root).map(|s| s.0);
        job.check()?;
        let mut progress = Progress {
            phase: Phase::Deleting,
            done: 0,
            total: ids.len(),
        };
        report(progress);
        let (mut files, mut bytes, mut folders, mut failure) = (0, 0, 0, None);
        for &j in ids.iter().rev() {
            let path = match self.verify(j) {
                Ok(p) => p,
                Err(e) => {
                    failure = Some((j, e));
                    break;
                }
            };
            if let Some(s) = &self.source {
                if !s.system || s.removable {
                    if let Err(e) = s.writable() {
                        failure = Some((j, e));
                        break;
                    }
                }
            }
            let folder = self.nodes[j].children.is_some();
            let result = if folder {
                fs::remove_dir(&path).and_then(|_| match fs::symlink_metadata(&path) {
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
                    _ => Err(std::io::Error::other("Папка всё ещё доступна или занята")),
                })
            } else {
                delete_file(&path)
            };
            if let Err(e) = result {
                failure = Some((j, write_error(e)));
                break;
            }
            self.nodes[j].deleted = true;
            if folder {
                folders += 1
            } else {
                files += 1;
                bytes += self.nodes[j].bytes
            }
            progress.done += 1;
            report(progress);
        }
        report(Progress {
            phase: Phase::Refreshing,
            done: progress.done,
            total: progress.total,
        });
        if progress.done > 0 {
            self.revision += 1;
            if failure.is_some() {
                for &j in ids.iter().rev() {
                    if !self.nodes[j].deleted && self.nodes[j].children.is_some() {
                        self.refresh_branch(j)
                    }
                }
            }
            for j in dirty.into_iter().rev() {
                self.refresh_branch(j)
            }
        }
        while parent != 0 && self.nodes[parent].deleted {
            parent = self.nodes[parent].parent
        }
        let after = crate::volumes::space(&self.root).map(|s| s.0);
        if let (Some(source), Some(free)) = (&mut self.source, after) {
            source.free = free;
        }
        let (failed_path, error) = failure
            .map(|(id, reason)| (self.path_of(id).display().to_string(), reason))
            .unzip();
        Ok(Deleted {
            remaining: roots
                .into_iter()
                .filter(|&id| !self.nodes[id].deleted)
                .collect(),
            failed_path,
            before,
            after,
            root: self.home(),
            parent: self.page(token, parent, "", 0)?,
            files,
            bytes,
            folders,
            error,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn extended_drive_paths_share_the_normal_policy() {
        let policy = Policy {
            profile: Some(folded(Path::new(r"C:\Users\Tester"))),
            libraries: vec![],
            running: None,
            protected: vec![folded(Path::new(r"C:\Users\Tester\AppData\Local\Packages"))],
        };
        for root in [r"C:\", r"\\?\C:\"] {
            let drive = Path::new(root);
            let dir = drive.join(r"Users\Tester");
            assert!(policy
                .check(drive, &dir.join(r"AppData\Local\Temp\file.tmp"))
                .is_none());
            assert!(policy
                .check(drive, &dir.join(r"AppData\Local\Packages\data"))
                .is_some());
            assert!(policy
                .check(drive, &drive.join(r"Users\Other\Downloads\data"))
                .is_some());
        }
    }
    fn scan(p: &Path) -> Tree {
        Tree::scan(p, &std::sync::atomic::AtomicBool::new(false), |_, _| {}).unwrap()
    }
    fn tree() -> (tempfile::TempDir, PathBuf, Tree, usize) {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().canonicalize().unwrap();
        fs::create_dir_all(root.join("Projects/nested")).unwrap();
        fs::write(root.join("Projects/nested/a.txt"), "abc").unwrap();
        fs::write(root.join("Projects/b.txt"), "xy").unwrap();
        fs::write(root.join("keep.txt"), "keep").unwrap();
        let tree = scan(&root);
        let id = tree
            .home()
            .rows
            .iter()
            .find(|r| r.name == "Projects")
            .unwrap()
            .id;
        (t, root, tree, id)
    }
    #[test]
    fn cancelled_reader_cannot_hold_navigation_or_replace_the_next_review() {
        use crate::disk::Reads;
        use std::sync::{mpsc::sync_channel, RwLock};
        let (_t, p, tree, id) = tree();
        let token = tree.token.clone();
        let reads = Reads::default();
        let map = RwLock::new(tree);
        let first = reads.begin();
        let job = reads.claim(first).unwrap();
        let (ready, waiting) = sync_channel(0);
        let (resume, next) = sync_channel(0);
        let ticket = std::thread::scope(|scope| {
            let key = token.as_str();
            let map = &map;
            let old = scope.spawn(move || {
                map.read()
                    .unwrap()
                    .review(key, &[id], None, &Rules::default(), job, |p| {
                        if p.done == 1 {
                            ready.send(()).unwrap();
                            next.recv().unwrap();
                        }
                    })
            });
            waiting.recv().unwrap();
            reads.cancel(first);
            // Even while a previous OS read is outstanding, another read
            // can navigate the tree and complete a fresh review.
            let tree = map.try_read().unwrap();
            assert_eq!(tree.page(key, id, "", 0).unwrap().matches, 2);
            let retry = reads.begin();
            let selection = tree
                .review(
                    key,
                    &[id],
                    None,
                    &Rules::default(),
                    reads.claim(retry).unwrap(),
                    |_| {},
                )
                .unwrap();
            reads.cancel(first);
            resume.send(()).unwrap();
            assert!(old.join().unwrap().is_err());
            assert!(p.join("Projects/nested/a.txt").exists());
            selection.ticket
        });
        let result = map.write().unwrap().delete(&token, &ticket).unwrap();
        assert_eq!((result.files, result.folders, result.error), (2, 2, None));
        assert!(!p.join("Projects").try_exists().unwrap());
        assert_eq!(fs::read(p.join("keep.txt")).unwrap(), b"keep");
    }

    #[test]
    fn closing_a_completed_preview_invalidates_its_ticket() {
        let (_t, root, mut tree, id) = tree();
        let key = tree.token.clone();
        let reads = crate::disk::Reads::default();
        let request = reads.begin();
        let preview = tree
            .review(
                &key,
                &[id],
                None,
                &Rules::default(),
                reads.claim(request).unwrap(),
                |_| {},
            )
            .unwrap();
        reads.cancel(request);
        assert!(tree.delete(&key, &preview.ticket).is_err());
        assert_eq!(fs::read(root.join("Projects/b.txt")).unwrap(), b"xy");
    }

    #[test]
    fn reports_verified_counts_and_only_confirms_absent_objects() {
        let (_t, p, mut tree, id) = tree();
        let key = tree.token.clone();
        let mut events = Vec::new();
        let plan = tree
            .review(
                &key,
                &[id],
                None,
                &Rules::default(),
                ReadJob::default(),
                |e| events.push(e),
            )
            .unwrap();
        let result = tree
            .delete_with_progress(&key, &plan.ticket, |e| {
                if e.phase == Phase::Deleting && e.done == e.total {
                    assert!(!p.join("Projects").try_exists().unwrap());
                }
                events.push(e);
            })
            .unwrap();
        assert_eq!(result.error, None);
        for phase in [Phase::Review, Phase::Checking, Phase::Deleting] {
            let progress: Vec<_> = events
                .iter()
                .filter(|e| e.phase == phase)
                .map(|p| (p.done, p.total))
                .collect();
            assert_eq!(progress, [(0, 4), (1, 4), (2, 4), (3, 4), (4, 4)]);
        }
        assert_eq!(events.last().unwrap().phase, Phase::Refreshing);
    }

    #[test]
    fn late_child_stays_safe_and_partial_progress_does_not_reach_total() {
        let (_t, p, mut tree, id) = tree();
        let key = tree.token.clone();
        let plan = tree.prepare_delete(&key, id).unwrap();
        let extra = p.join("Projects/new.txt");
        let mut last = 0;
        let result = tree
            .delete_with_progress(&key, &plan.ticket, |e| {
                if e.phase == Phase::Deleting {
                    if e.done == 1 {
                        fs::write(&extra, "new content").unwrap();
                    }
                    last = e.done;
                    assert!(e.done < e.total);
                }
            })
            .unwrap();
        assert!(result.error.is_some());
        assert_eq!((result.files, result.folders, last), (2, 1, 3));
        assert_eq!(
            result.failed_path,
            Some(p.join("Projects").display().to_string())
        );
        assert_eq!(fs::read(&extra).unwrap(), b"new content");
        assert!(result.root.rows.iter().any(|r| r.id == id));
        assert!(tree.prepare_delete(&key, id).is_err());
        assert_eq!(fs::read(p.join("keep.txt")).unwrap(), b"keep");
    }

    #[test]
    fn equal_count_rename_fails_before_deletion_even_if_folder_time_is_restored() {
        let (_t, root, mut tree, id) = tree();
        let key = tree.token.clone();
        let preview = tree.prepare_delete(&key, id).unwrap();
        let dir = root.join("Projects");
        let stamp = fs::metadata(&dir).unwrap().modified().unwrap();
        fs::rename(dir.join("b.txt"), dir.join("c.txt")).unwrap();
        #[cfg(unix)]
        fs::File::open(&dir).unwrap().set_modified(stamp).unwrap();
        #[cfg(not(unix))]
        let _ = stamp;
        assert!(tree
            .delete_with_progress(&key, &preview.ticket, |e| assert_eq!(
                e.phase,
                Phase::Checking
            ))
            .is_err());
        assert!(dir.join("nested/a.txt").is_file() && dir.join("c.txt").is_file());
    }

    #[cfg(windows)]
    #[test]
    fn busy_file_never_yields_a_successful_folder_receipt() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_t, root, mut tree, id) = tree();
        let key = tree.token.clone();
        let preview = tree.prepare_delete(&key, id).unwrap();
        let path = root.join("Projects/nested/a.txt");
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        if let Ok(result) = tree.delete(&key, &preview.ticket) {
            assert!(result.error.is_some());
            assert!(result.root.rows.iter().any(|r| r.id == id));
        }
        drop(lock);
        assert!(root.join("Projects").is_dir());
        assert_eq!(fs::read(path).unwrap(), b"abc");
        assert!(root.join("keep.txt").is_file());
    }
    #[test]
    fn removes_confirmed_branch_and_updates_totals() {
        let (_t, p, mut tree, id) = tree();
        let key = tree.token.clone();
        let preview = tree.prepare_delete(&key, id).unwrap();
        assert_eq!((preview.item.files, preview.folders), (2, 2));
        let result = tree.delete(&key, &preview.ticket).unwrap();
        assert_eq!((result.files, result.bytes, result.folders), (2, 5, 2));
        assert_eq!(
            (result.root.current.bytes, result.root.current.files),
            (4, 1)
        );
        assert!(!p.join("Projects").exists() && p.join("keep.txt").is_file());
        assert!(tree.delete(&key, &preview.ticket).is_err());
        assert!(tree.page(&key, id, "", 0).is_err());
    }
    #[test]
    fn refuses_stale_or_unconfirmed_deletes() {
        let (_t, p, mut tree, id) = tree();
        let key = tree.token.clone();
        assert!(tree.prepare_delete("bad", id).is_err());
        assert!(tree.prepare_delete(&key, 0).is_err());
        assert!(tree.prepare_delete(&key, usize::MAX).is_err());
        let preview = tree.prepare_delete(&key, id).unwrap();
        assert!(tree.delete(&key, "wrong").is_err());
        assert!(tree.delete(&key, &preview.ticket).is_err());
        let preview = tree.prepare_delete(&key, id).unwrap();
        fs::write(p.join("Projects/new.txt"), "new").unwrap();
        assert!(tree.delete(&key, &preview.ticket).is_err());
        assert!(p.join("Projects/b.txt").is_file() && p.join("Projects/new.txt").is_file());
    }
    #[test]
    fn blocks_system_entries_and_changed_files() {
        let (_t, p, _, _) = tree();
        fs::create_dir(p.join("Windows")).unwrap();
        fs::write(p.join("Windows/core"), "a").unwrap();
        let mut tree = scan(&p);
        let key = tree.token.clone();
        let id = tree
            .home()
            .rows
            .iter()
            .find(|r| r.name == "Windows")
            .unwrap()
            .id;
        let file = tree.page(&key, id, "", 0).unwrap().rows[0].id;
        assert!(tree.prepare_delete(&key, id).is_err());
        assert!(tree.prepare_delete(&key, file).is_err());
        let keep = tree
            .home()
            .rows
            .iter()
            .find(|r| r.name == "keep.txt")
            .unwrap()
            .id;
        let preview = tree.prepare_delete(&key, keep).unwrap();
        fs::write(p.join("keep.txt"), "changed").unwrap();
        assert!(tree.delete(&key, &preview.ticket).is_err());
        assert_eq!(fs::read(p.join("keep.txt")).unwrap(), b"changed")
    }
    #[test]
    fn removes_one_file_without_its_parent() {
        let (_t, p, mut tree, id) = tree();
        let key = tree.token.clone();
        let file = tree
            .page(&key, id, "", 0)
            .unwrap()
            .rows
            .iter()
            .find(|r| !r.folder)
            .unwrap()
            .id;
        let preview = tree.prepare_delete(&key, file).unwrap();
        let result = tree.delete(&key, &preview.ticket).unwrap();
        assert_eq!(
            (result.parent.current.bytes, result.root.current.bytes),
            (3, 7)
        );
        assert!(p.join("Projects").is_dir() && !p.join("Projects/b.txt").exists());
    }
    #[cfg(unix)]
    #[test]
    fn refuses_links_in_subtree() {
        let (_t, p, _, _) = tree();
        std::os::unix::fs::symlink(p.join("keep.txt"), p.join("Projects/link")).unwrap();
        let mut tree = scan(&p);
        let key = tree.token.clone();
        let id = tree
            .home()
            .rows
            .iter()
            .find(|r| r.name == "Projects")
            .unwrap()
            .id;
        assert!(tree.prepare_delete(&key, id).is_err());
        assert!(p.join("keep.txt").is_file());
    }
}

#[cfg(test)]
mod batch_tests {
    use super::*;
    use std::sync::atomic::AtomicBool;
    #[test]
    fn collapse_nested_targets_and_update_both_branches() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        for file in ["Left/tree/old.txt", "Right/other.dat", "Right/keep.txt"] {
            let p = base.join(file);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, b"12345").unwrap()
        }
        let mut tree = Tree::scan(&base, &AtomicBool::new(false), |_, _| {}).unwrap();
        let k = tree.home().token;
        let id = |s: &str| tree.find(&k, s, 0).unwrap().rows[0].item.id;
        let (left, child, deep, other) = (id("Left"), id("old"), id("tree"), id("other"));
        let plan = tree
            .prepare_many(&k, &[left, child, other, left], deep)
            .unwrap();
        assert_eq!(
            (plan.item.files, plan.item.bytes, plan.entries.len()),
            (2, 10, 2)
        );
        let out = tree.delete(&k, &plan.ticket).unwrap();
        assert_eq!(
            (
                out.folders,
                out.files,
                out.bytes,
                out.parent.current.id,
                out.root.current.files
            ),
            (2, 2, 10, 0, 1)
        );
        assert_eq!(out.root.rows[0].bytes, 5);
        assert!(base.join("Right/keep.txt").is_file());
        assert!(tree.delete(&k, &plan.ticket).is_err())
    }
    #[test]
    fn no_partial_start_after_any_staged_item_changes() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        for file in ["a.txt", "b.txt"] {
            fs::write(base.join(file), "old").unwrap()
        }
        let mut tree = Tree::scan(&base, &AtomicBool::new(false), |_, _| {}).unwrap();
        let root = tree.home();
        let ids = root.rows.iter().map(|r| r.id).collect::<Vec<_>>();
        let plan = tree.prepare_many(&root.token, &ids, 0).unwrap();
        fs::write(base.join("b.txt"), "different").unwrap();
        assert!(tree.delete(&root.token, &plan.ticket).is_err());
        assert!(base.join("a.txt").is_file());
        assert!(tree.prepare_many(&root.token, &[0, ids[0]], 0).is_err());
        assert!(tree.prepare_many(&root.token, &[], 0).is_err())
    }
}
