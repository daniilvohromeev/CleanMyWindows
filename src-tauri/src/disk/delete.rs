// The frontend can request an item from the current scan, never supply a path.
// No recursive delete API: visit only the exact entries already reviewed.
use super::{fs, now, Node, Page, Path, PathBuf, Row, Tree};
use crate::{delete_file, ordinary, stamp, valid};
use serde::Serialize;

const CHANGED: &str = "Состав или свойства объекта изменились. Повторите анализ диска.";
const STALE: &str = "Карта устарела. Повторите анализ диска.";
const BLOCKED: &str = "Системная или служебная папка. Удаление недоступно.";

#[derive(Serialize)]
pub struct Target {
    pub item: Row,
    pub path: String,
}
#[derive(Serialize)]
pub struct Confirmation {
    pub entries: Vec<Target>,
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
    pub(super) fn blocked(&self, id: usize) -> Option<&'static str> {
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
        if self.rules.intersects(&path) {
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
    fn verify(&self, id: usize, contents: bool) -> Result<PathBuf, String> {
        let n = &self.nodes[id];
        let path = self.path_of(id);
        if n.deleted || n.protected || n.skipped != 0 || !valid(&path) {
            return Err(CHANGED.into());
        }
        let meta = fs::symlink_metadata(&path).map_err(|_| CHANGED)?;
        if Node::protected_metadata(&meta)
            || n.children.is_some() != meta.is_dir()
            || n.created != meta.created().ok()
            || (contents || meta.is_file()) && (n.modified.is_none() || stamp(&meta) != n.modified)
            || (meta.is_file() && n.bytes != meta.len())
        {
            return Err(CHANGED.into());
        }
        if contents {
            if let Some(children) = &n.children {
                let mut count = 0;
                for entry in fs::read_dir(&path).map_err(|_| CHANGED)? {
                    entry.map_err(|_| CHANGED)?;
                    count += 1;
                }
                if count != children.len() {
                    return Err(CHANGED.into());
                }
            }
        }
        Ok(path)
    }
    fn checked_subtree(&self, id: usize) -> Result<Vec<usize>, String> {
        if let Some(s) = &self.source {
            s.writable()?;
        }
        if self.nodes.get(id).is_none() {
            return Err(STALE.into());
        }
        if let Some(reason) = self.blocked(id) {
            return Err(reason.into());
        }
        let mut ids = vec![id];
        let mut i = 0;
        while i < ids.len() {
            let j = ids[i];
            let path = self.verify(j, true)?;
            if let Some(reason) = self.policy.check(self.policy_root(), &path) {
                return Err(reason.into());
            }
            if let Some(children) = &self.nodes[j].children {
                ids.extend(children.iter().copied())
            }
            i += 1;
        }
        Ok(ids)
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
        self.confirmation = None;
        self.directory(token, view)?;
        if self.nodes[view].children.is_none() {
            return Err(STALE.into());
        }
        let roots = self.targets(requested)?;
        let mut nodes = Vec::new();
        let mut entries = Vec::with_capacity(roots.len());
        let mut item = self.row(roots[0]);
        for &id in &roots {
            nodes.extend(self.checked_subtree(id)?);
            entries.push(Target {
                item: self.row(id),
                path: self.path_of(id).display().to_string(),
            });
        }
        if roots.len() > 1 {
            item.files = entries.iter().map(|t| t.item.files).sum();
            item.bytes = entries.iter().map(|t| t.item.bytes).sum();
            item.folder = true;
        }
        let folders = nodes.len() - item.files as usize;
        let allocated = nodes
            .iter()
            .filter(|&&id| self.nodes[id].children.is_none())
            .try_fold(0_u64, |sum, &id| {
                sum.checked_add(crate::volumes::allocated(&self.path_of(id))?)
            });
        let ticket = now().to_string();
        self.confirmation = Some((ticket.clone(), roots, view));
        Ok(Confirmation {
            allocated,
            ticket,
            path: entries[0].path.clone(),
            item,
            folders,
            entries,
        })
    }
    fn refresh_branch(&mut self, id: usize) {
        let Some(mut children) = self.nodes[id].children.take() else {
            return;
        };
        children.retain(|&child| !self.nodes[child].deleted);
        children.sort_unstable_by_key(|&j| std::cmp::Reverse(self.nodes[j].bytes));
        self.nodes[id].bytes = children.iter().map(|&i| self.nodes[i].bytes).sum();
        self.nodes[id].files = children.iter().map(|&i| self.nodes[i].files).sum();
        self.nodes[id].children = Some(children);
        if id != 0 {
            self.nodes[id].modified = fs::symlink_metadata(self.path_of(id))
                .ok()
                .and_then(|m| stamp(&m))
        }
    }
    pub fn delete(&mut self, token: &str, ticket: &str) -> Result<Deleted, String> {
        let (expected, roots, mut parent) = self.confirmation.take().ok_or(STALE)?;
        if self.token != token || ticket != expected {
            return Err(STALE.into());
        }
        // Preflight every branch before mutating any of them.
        let mut ids = Vec::new();
        let mut dirty = std::collections::BTreeSet::new();
        for &id in &roots {
            ids.extend(self.checked_subtree(id)?);
            dirty.extend(self.ancestors(self.nodes[id].parent));
        }
        let before = crate::volumes::space(&self.root).map(|s| s.0);
        let (mut files, mut bytes, mut folders, mut error) = (0, 0, 0, None);
        for &j in ids.iter().rev() {
            let path = match self.verify(j, false) {
                Ok(p) => p,
                Err(e) => {
                    error = Some(e);
                    break;
                }
            };
            if let Some(s) = &self.source {
                if !s.system || s.removable {
                    if let Err(e) = s.writable() {
                        error = Some(e);
                        break;
                    }
                }
            }
            let folder = self.nodes[j].children.is_some();
            let result = if folder {
                fs::remove_dir(&path)
            } else {
                delete_file(&path)
            };
            if let Err(e) = result {
                error = Some(format!("Не удалось удалить {}. {e}", path.display()));
                break;
            }
            self.nodes[j].deleted = true;
            if folder {
                folders += 1
            } else {
                files += 1;
                bytes += self.nodes[j].bytes
            }
        }
        for &j in ids.iter().rev() {
            if !self.nodes[j].deleted {
                self.refresh_branch(j)
            }
        }
        for j in dirty.into_iter().rev() {
            self.refresh_branch(j)
        }
        while parent != 0 && self.nodes[parent].deleted {
            parent = self.nodes[parent].parent
        }
        let after = crate::volumes::space(&self.root).map(|s| s.0);
        if let (Some(source), Some(free)) = (&mut self.source, after) {
            source.free = free;
        }
        Ok(Deleted {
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
