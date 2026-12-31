pub mod history;
// Only one level at a time crosses IPC.
#[cfg(test)]
mod benchmark;
mod delete;
mod progress;
mod refresh;
pub use progress::{throttle, Phase, Progress, ReadJob, Reads};
pub use refresh::{review_selection, Changes};
pub mod summary;
mod usage;
mod walk;
use crate::volumes::Source;
pub(crate) use delete::Policy;
pub use delete::{Confirmation, Deleted};
pub use usage::{Level, Space};
// Paths are reconstructed from node IDs; the client never supplies a path.
use super::{now, AtomicBool, HashSet, Ordering, Path, PathBuf};
use serde::Serialize;
use std::fs;

#[derive(Default)]
struct Node {
    name: Box<str>,
    modified: Option<u64>,
    created: Option<std::time::SystemTime>,
    deleted: bool,
    protected: bool,
    cloud: u32,
    parent: usize,
    bytes: u64,
    files: u64,
    skipped: u64,
    // Leaves are the common case when walking a whole volume. Box just
    // the directory vectors to save two words for every file on the map.
    #[expect(clippy::box_collection, reason = "Keep file nodes compact")]
    children: Option<Box<Vec<usize>>>,
}
pub struct Tree {
    nodes: Vec<Node>,
    root: PathBuf,
    source: Option<Source>,
    policy: delete::Policy,
    rules: crate::protection::Rules,
    confirmation: std::sync::Mutex<Option<delete::Ticket>>,
    token: String,
    revision: u64,
    pub executables: HashSet<String>,
}
#[derive(Serialize, Clone)]
pub struct Row {
    pub modified: Option<u64>,
    pub cloud: u32,
    pub id: usize,
    pub name: String,
    pub bytes: u64,
    pub files: u64,
    pub skipped: u64,
    pub folder: bool,
    pub blocked: Option<&'static str>,
}
#[derive(Serialize)]
pub struct Page {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resume: Option<Box<Page>>,
    pub source: Option<Source>,
    pub token: String,
    pub path: String,
    pub trail: Vec<Row>,
    pub current: Row,
    pub matched_bytes: u64,
    pub rows: Vec<Row>,
    pub matches: usize,
}

pub fn system_root() -> Result<PathBuf, String> {
    let drive =
        std::env::var("SystemDrive").map_err(|_| "Не удалось определить системный том Windows")?;
    if drive.len() != 2 || !drive.as_bytes()[0].is_ascii_alphabetic() || !drive.ends_with(':') {
        return Err("Недопустимый системный диск".into());
    }
    Ok(PathBuf::from(format!("{}\\", drive.to_ascii_uppercase())))
}

pub(crate) fn skip(m: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) != 0 {
            return true;
        }
    }
    m.is_symlink() || !(m.is_dir() || m.is_file())
}

#[derive(Serialize)]
pub struct Match {
    pub item: Row,
    pub path: PathBuf,
    pub parent: usize,
}
#[derive(Serialize)]
pub struct ResultPage {
    pub total: usize,
    pub rows: Vec<Match>,
}

impl Tree {
    pub fn file_snapshot(&self, token: &str, id: usize) -> Result<(PathBuf, u64, u64), String> {
        self.directory(token, id)?;
        self.attached()?;
        let n = &self.nodes[id];
        if n.children.is_some() || self.rules.covers(&self.path_of(id)) {
            return Err("Предпросмотр недоступен".into());
        }
        let path = self.path_of(id);
        if self.policy.check(self.policy_root(), &path).is_some() {
            return Err("Предпросмотр недоступен".into());
        }
        Ok((path, n.bytes, n.modified.ok_or("Предпросмотр недоступен")?))
    }

    pub fn bind(&mut self, source: Source) -> Result<(), String> {
        if self.root != source.root {
            return Err("Карта устарела. Повторите анализ диска.".into());
        }
        self.source = Some(source.refresh()?);
        Ok(())
    }
    pub fn attached(&self) -> Result<(), String> {
        if let Some(s) = &self.source {
            s.refresh()?;
        }
        Ok(())
    }
    fn policy_root(&self) -> &Path {
        self.source
            .as_ref()
            .map(|s| s.policy_root())
            .unwrap_or(&self.root)
    }
    pub fn find(&self, token: &str, query: &str, offset: usize) -> Result<ResultPage, String> {
        self.find_for(token, query, offset, &self.rules)
    }
    pub fn find_for(
        &self,
        token: &str,
        query: &str,
        offset: usize,
        rules: &crate::protection::Rules,
    ) -> Result<ResultPage, String> {
        self.directory(token, 0)?;
        self.attached()?;
        let text = query.trim().to_lowercase();
        let mut rows = Vec::new();
        let mut total = 0;
        if !text.is_empty() {
            for (id, n) in self.nodes.iter().enumerate().skip(1) {
                if n.deleted || !n.name.to_lowercase().contains(&text) {
                    continue;
                }
                if total >= offset && rows.len() < 50 {
                    rows.push(Match {
                        item: self.row(id, rules),
                        path: self.path_of(id),
                        parent: n.parent,
                    })
                }
                total += 1;
            }
        }
        Ok(ResultPage { total, rows })
    }

    pub fn rules(&mut self, rules: crate::protection::Rules) {
        self.rules = rules;
    }
    pub fn scan(
        root: &Path,
        stop: &AtomicBool,
        event: impl FnMut(usize, &str),
    ) -> Result<Self, String> {
        Self::scan_with_workers(root, stop, event, walk::workers())
    }
    fn scan_with_workers(
        root: &Path,
        stop: &AtomicBool,
        event: impl FnMut(usize, &str),
        workers: usize,
    ) -> Result<Self, String> {
        if !root.is_absolute() || !root.is_dir() {
            return Err("Том недоступен".into());
        }
        let mut nodes = vec![Node {
            name: root.to_string_lossy().to_string().into(),
            children: Some(Box::default()),
            ..Node::default()
        }];
        let executables = walk::collect(root, stop, event, Some(&mut nodes), workers)?;
        for i in (0..nodes.len()).rev() {
            if i % 512 == 0 && stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            if let Some(mut c) = nodes[i].children.take() {
                c.sort_unstable_by_key(|&j| std::cmp::Reverse(nodes[j].bytes));
                nodes[i].children = Some(c);
            }
            if i > 0 {
                let p = nodes[i].parent;
                nodes[p].bytes += nodes[i].bytes;
                nodes[p].files += nodes[i].files;
                nodes[p].skipped += nodes[i].skipped;
                nodes[p].cloud = nodes[p].cloud.saturating_add(nodes[i].cloud);
            }
        }

        Ok(Self {
            nodes,
            root: root.to_path_buf(),
            source: None,
            policy: delete::Policy::new(),
            rules: Default::default(),
            confirmation: Default::default(),
            executables,
            token: now().to_string(),
            revision: 0,
        })
    }
    fn row(&self, i: usize, rules: &crate::protection::Rules) -> Row {
        let n = &self.nodes[i];
        Row {
            modified: n.modified,
            cloud: n.cloud,
            id: i,
            name: n.name.to_string(),
            bytes: n.bytes,
            files: n.files,
            skipped: n.skipped,
            folder: n.children.is_some(),
            blocked: self.blocked(i, rules),
        }
    }
    fn ancestors(&self, mut i: usize) -> Vec<usize> {
        let mut ids = vec![i];
        while i != 0 {
            i = self.nodes[i].parent;
            ids.push(i)
        }
        ids.reverse();
        ids
    }
    pub fn directory(&self, token: &str, i: usize) -> Result<PathBuf, String> {
        if self.token != token || i >= self.nodes.len() || self.nodes[i].deleted {
            return Err("Карта изменилась. Повторите анализ.".into());
        }
        let mut path = self.root.clone();
        for j in self.ancestors(i).into_iter().skip(1) {
            if self.nodes[j].children.is_some() {
                path.push(&*self.nodes[j].name);
            }
        }
        Ok(path)
    }
    pub fn page(&self, token: &str, i: usize, query: &str, offset: usize) -> Result<Page, String> {
        self.page_for(token, i, query, offset, &self.rules)
    }
    pub fn page_for(
        &self,
        token: &str,
        i: usize,
        query: &str,
        offset: usize,
        rules: &crate::protection::Rules,
    ) -> Result<Page, String> {
        let path = self.directory(token, i)?;
        let children = self.nodes[i].children.as_ref().ok_or("Это не папка")?;
        let q = query.trim().to_lowercase();
        let mut rows = Vec::new();
        let mut matches = 0;
        let mut matched_bytes = 0;
        if q.is_empty() {
            matches = children.len();
            matched_bytes = self.nodes[i].bytes;
            rows.extend(
                children
                    .iter()
                    .skip(offset)
                    .take(100)
                    .map(|&j| self.row(j, rules)),
            );
        } else {
            for &j in children.iter() {
                if !q.is_empty() && !self.nodes[j].name.to_lowercase().contains(&q) {
                    continue;
                }
                if matches >= offset && rows.len() < 100 {
                    rows.push(self.row(j, rules))
                }
                matched_bytes += self.nodes[j].bytes;
                matches += 1;
            }
        }
        Ok(Page {
            resume: None,
            source: self.source.clone(),
            token: self.token.clone(),
            path: path.display().to_string(),
            trail: self
                .ancestors(i)
                .into_iter()
                .map(|j| self.row(j, rules))
                .collect(),
            current: self.row(i, rules),
            matched_bytes,
            rows,
            matches,
        })
    }
    // Resolve a previous breadcrumb against the new index. An ID is only
    // valid for one map. Never accept a path supplied by the frontend.
    pub fn resume_from(&self, old: &Tree, token: &str, view: usize) -> Option<Box<Page>> {
        if self.root != old.root
            || self.source.as_ref().map(|s| &s.id) != old.source.as_ref().map(|s| &s.id)
        {
            return None;
        }
        old.directory(token, view).ok()?;
        let mut current = 0;
        for previous in old.ancestors(view).into_iter().skip(1) {
            let name = &old.nodes[previous].name;
            let Some(&next) = self.nodes[current].children.as_ref()?.iter().find(|&&id| {
                let node = &self.nodes[id];
                node.children.is_some() && !node.deleted && &node.name == name
            }) else {
                break;
            };
            current = next;
        }
        if current == 0 {
            return None;
        }
        self.page(&self.token, current, "", 0).ok().map(Box::new)
    }

    pub fn home(&self) -> Page {
        self.page(&self.token, 0, "", 0).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn complete_tree_includes_system_hidden_and_deep_data() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        for path in [
            "Windows/System32/demo.EXE",
            "Program Files/App/x",
            "Users/A/.git/a",
            "Projects/node_modules/b",
            "other/.hidden",
            "pagefile.sys",
        ] {
            let p = root.join(path);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, "123").unwrap();
        }
        let tree = Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
        let home = tree.home();
        assert_eq!((home.current.files, home.current.bytes), (6, 18));
        assert!(tree.executables.contains("demo.exe"));
        let win = tree.page(&home.token, 0, "WINDOWS", 0).unwrap().rows[0].id;
        let sub = tree.page(&home.token, win, "", 0).unwrap();
        assert_eq!(sub.rows[0].name, "System32");
        assert_eq!(sub.trail.len(), 2);
        let deeper = tree.page(&home.token, sub.rows[0].id, ".exe", 0).unwrap();
        assert_eq!(deeper.trail.len(), 3);
        assert_eq!(deeper.matched_bytes, 3);
        assert!(!deeper.rows[0].folder);
        assert!(tree.directory("expired", win).is_err());
        assert!(tree.page(&home.token, usize::MAX, "", 0).is_err());
        assert!(Tree::scan(&root, &AtomicBool::new(true), |_, _| {}).is_err());
    }
    #[test]
    fn page_limit_does_not_limit_total() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        for i in 0..117 {
            fs::write(root.join(format!("row{i}")), "x").unwrap()
        }
        let t = Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
        let p = t.home();
        assert_eq!((p.matches, p.rows.len(), p.current.bytes), (117, 100, 117));
        let next = t.page(&p.token, 0, "", 100).unwrap();
        assert_eq!(next.rows.len(), 17);
        assert_eq!(next.matched_bytes, 117);
        assert_eq!(t.page(&p.token, 0, "row11", 0).unwrap().matched_bytes, 8);
        assert_eq!(
            t.page(&p.token, 0, "no-such-item", 0)
                .unwrap()
                .matched_bytes,
            0
        );
    }
    #[cfg(unix)]
    #[test]
    fn skips_links_even_if_they_point_back_to_root() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        std::os::unix::fs::symlink(&root, root.join("loop")).unwrap();
        assert_eq!(
            Tree::scan(&root, &AtomicBool::new(false), |_, _| {})
                .unwrap()
                .home()
                .current
                .skipped,
            1
        );
    }
}

// A second pass before permanent cleanup costs no additional directory tree.
pub fn executable_names(
    root: &Path,
    stop: &AtomicBool,
    event: impl FnMut(usize, &str),
) -> Result<HashSet<String>, String> {
    walk::collect(root, stop, event, None, walk::workers())
}
#[cfg(test)]
mod source_tests {
    use super::*;
    #[test]
    fn search_whole_map_and_refuse_replaced_root() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let root = base.join("selected");
        fs::create_dir_all(root.join("deep/files")).unwrap();
        fs::write(root.join("deep/files/needle.TXT"), "content").unwrap();
        let mut t = Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
        t.bind(Source::capture(&root).unwrap()).unwrap();
        let hits = t.find(&t.token, "NEEDLE", 0).unwrap();
        assert_eq!(hits.total, 1);
        assert!(hits.rows[0].path.ends_with("files/needle.TXT"));
        assert_eq!(
            t.page(&t.token, hits.rows[0].parent, "", 0)
                .unwrap()
                .current
                .name,
            "files"
        );
        fs::rename(&root, base.join("old")).unwrap();
        fs::create_dir_all(&root).unwrap();
        assert!(t.attached().is_err() || t.source.as_ref().unwrap().readonly);
        assert!(t
            .prepare_delete(&t.token.clone(), hits.rows[0].item.id)
            .is_err())
    }
}
