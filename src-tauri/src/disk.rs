// The disk tree is read-only. Only one level at a time crosses IPC.
// Paths are reconstructed from node IDs; the client never supplies a path.
use super::{now, AtomicBool, HashSet, Ordering, Path, PathBuf};
use serde::Serialize;
use std::fs;

#[derive(Default)]
struct Node {
    name: Box<str>,
    parent: usize,
    bytes: u64,
    files: u64,
    skipped: u64,
    children: Option<Box<Vec<usize>>>,
}
pub struct Tree {
    nodes: Vec<Node>,
    root: PathBuf,
    token: String,
    pub executables: HashSet<String>,
}
#[derive(Serialize, Clone)]
pub struct Row {
    pub id: usize,
    pub name: String,
    pub bytes: u64,
    pub files: u64,
    pub skipped: u64,
    pub folder: bool,
}
#[derive(Serialize)]
pub struct Page {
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

impl Tree {
    pub fn scan(
        root: &Path,
        stop: &AtomicBool,
        mut event: impl FnMut(usize, &str),
    ) -> Result<Self, String> {
        if !root.is_absolute() || !root.is_dir() {
            return Err("Том недоступен".into());
        }
        let mut nodes = vec![Node {
            name: root.to_string_lossy().to_string().into(),
            children: Some(Box::default()),
            ..Node::default()
        }];
        let mut pending = vec![(0, root.to_path_buf())];
        let mut executables = HashSet::new();
        let mut n = 0;
        let mut timer = std::time::Instant::now();
        while let Some((parent, dir)) = pending.pop() {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            let entries = match fs::read_dir(&dir) {
                Ok(it) => it,
                Err(e) if parent == 0 => return Err(format!("Не удалось открыть том: {e}")),
                Err(_) => {
                    nodes[parent].skipped += 1;
                    continue;
                }
            };
            for result in entries {
                if stop.load(Ordering::Relaxed) {
                    return Err("Проверка остановлена".into());
                }
                if timer.elapsed().as_millis() > 160 {
                    event(n, &dir.to_string_lossy());
                    timer = std::time::Instant::now()
                }
                let Ok(entry) = result else {
                    nodes[parent].skipped += 1;
                    continue;
                };
                let Ok(meta) = entry.metadata() else {
                    nodes[parent].skipped += 1;
                    continue;
                };
                let Ok(name) = entry.file_name().into_string() else {
                    nodes[parent].skipped += 1;
                    continue;
                };
                if meta.is_file() && name.to_ascii_lowercase().ends_with(".exe") {
                    executables.insert(name.to_lowercase());
                }
                if skip(&meta) {
                    nodes[parent].skipped += 1;
                    continue;
                }
                let id = nodes.len();
                let mut child = Node {
                    name: name.into_boxed_str(),
                    parent,
                    ..Node::default()
                };
                if meta.is_dir() {
                    child.children = Some(Box::default());
                    pending.push((id, entry.path()));
                } else {
                    child.bytes = meta.len();
                    child.files = 1;
                    n += 1;
                }
                nodes[parent].children.as_mut().unwrap().push(id);
                nodes.push(child);
            }
        }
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
            }
        }
        event(n, &root.to_string_lossy());
        Ok(Self {
            nodes,
            root: root.to_path_buf(),
            executables,
            token: now().to_string(),
        })
    }
    fn row(&self, i: usize) -> Row {
        let n = &self.nodes[i];
        Row {
            id: i,
            name: n.name.to_string(),
            bytes: n.bytes,
            files: n.files,
            skipped: n.skipped,
            folder: n.children.is_some(),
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
        if self.token != token || i >= self.nodes.len() {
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
        let path = self.directory(token, i)?;
        let children = self.nodes[i].children.as_ref().ok_or("Это не папка")?;
        let q = query.trim().to_lowercase();
        let mut rows = Vec::new();
        let mut matches = 0;
        let mut matched_bytes = 0;
        if q.is_empty() {
            matches = children.len();
            matched_bytes = self.nodes[i].bytes;
            rows.extend(children.iter().skip(offset).take(100).map(|&j| self.row(j)));
        } else {
            for &j in children.iter() {
                if !q.is_empty() && !self.nodes[j].name.to_lowercase().contains(&q) {
                    continue;
                }
                if matches >= offset && rows.len() < 100 {
                    rows.push(self.row(j))
                }
                matched_bytes += self.nodes[j].bytes;
                matches += 1;
            }
        }
        Ok(Page {
            token: self.token.clone(),
            path: path.display().to_string(),
            trail: self.ancestors(i).into_iter().map(|j| self.row(j)).collect(),
            current: self.row(i),
            matched_bytes,
            rows,
            matches,
        })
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
    mut event: impl FnMut(usize, &str),
) -> Result<HashSet<String>, String> {
    let mut files = 0;
    let mut result = HashSet::new();
    let mut pending = vec![root.to_path_buf()];
    let mut timer = std::time::Instant::now();
    while let Some(path) = pending.pop() {
        if stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        let Ok(entries) = fs::read_dir(&path) else {
            if path == root {
                return Err("Том недоступен".into());
            }
            continue;
        };
        for entry in entries.flatten() {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.ends_with(".exe") {
                result.insert(name);
            }
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() && !skip(&meta) {
                    pending.push(entry.path())
                } else {
                    files += 1
                }
            }
            if timer.elapsed().as_millis() > 200 {
                event(files, &path.to_string_lossy());
                timer = std::time::Instant::now()
            }
        }
    }
    Ok(result)
}
