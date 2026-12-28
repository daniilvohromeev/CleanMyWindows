// Directory readers share no tree state. A single collector assigns parent-first
// IDs, emits progress and limits the amount of metadata in transit.
use super::*;
use std::sync::{
    mpsc::{channel, sync_channel, SyncSender},
    Mutex,
};
use std::time::Instant;

struct Batch {
    parent: usize,
    path: PathBuf,
    entries: Vec<Node>,
    exes: Vec<String>,
    skipped: u64,
    files: usize,
    done: bool,
}

fn read(
    parent: usize,
    path: PathBuf,
    stop: &AtomicBool,
    index: bool,
    tx: &SyncSender<Result<Batch, String>>,
) {
    let empty = || Batch {
        parent,
        path: path.clone(),
        entries: vec![],
        exes: vec![],
        skipped: 0,
        files: 0,
        done: false,
    };
    let mut batch = empty();
    match fs::read_dir(&path) {
        Err(err) if parent == 0 => {
            let _ = tx.send(Err(format!("Не удалось открыть том: {err}")));
            return;
        }
        Err(_) => batch.skipped += 1,
        Ok(dir) => {
            for result in dir {
                if stop.load(Ordering::Relaxed) {
                    break;
                }
                if batch.entries.len() + batch.files >= 512 {
                    if tx.send(Ok(batch)).is_err() {
                        return;
                    }
                    batch = empty();
                }
                let Ok(entry) = result else {
                    batch.skipped += 1;
                    continue;
                };
                let Ok(name) = entry.file_name().into_string() else {
                    batch.skipped += 1;
                    continue;
                };
                if name
                    .get(name.len().saturating_sub(4)..)
                    .is_some_and(|s| s.eq_ignore_ascii_case(".exe"))
                {
                    batch.exes.push(name.to_lowercase());
                }
                if !index && entry.file_type().is_ok_and(|t| !t.is_dir()) {
                    batch.files += 1;
                    continue;
                }
                let Ok(meta) = entry.metadata() else {
                    batch.skipped += 1;
                    continue;
                };
                if skip(&meta) {
                    if index && crate::cloud::placeholder(&entry.path()) {
                        batch.entries.push(Node {
                            name: name.into_boxed_str(),
                            protected: true,
                            cloud: 1,
                            skipped: 1,
                            parent,
                            modified: crate::stamp(&meta),
                            children: meta.is_dir().then(Box::default),
                            ..Default::default()
                        });
                        continue;
                    }
                    batch.skipped += 1;
                    continue;
                }
                let mut child = Node {
                    name: name.into_boxed_str(),
                    modified: crate::stamp(&meta),
                    created: meta.created().ok(),
                    protected: Node::protected_metadata(&meta),
                    parent,
                    ..Node::default()
                };
                if meta.is_dir() {
                    child.children = Some(Box::default())
                } else {
                    child.bytes = meta.len();
                    child.files = 1;
                    batch.files += 1;
                }
                batch.entries.push(child);
            }
        }
    }
    batch.done = true;
    let _ = tx.send(Ok(batch));
}

pub(super) fn workers() -> usize {
    std::thread::available_parallelism()
        .map_or(2, usize::from)
        .clamp(1, 4)
}

pub(super) fn collect(
    root: &Path,
    stop: &AtomicBool,
    mut event: impl FnMut(usize, &str),
    mut tree: Option<&mut Vec<Node>>,
    workers: usize,
) -> Result<HashSet<String>, String> {
    let mut exes = HashSet::new();
    let mut files = 0;
    let mut timer = Instant::now();
    let mut first_files = true;
    let index = tree.is_some();
    let (sender, recv) = channel();
    let jobs = Mutex::new(recv);
    std::thread::scope(|scope| {
        let send = sender;
        let (tx, rx) = sync_channel(workers * 2);
        for _ in 0..workers {
            let tx = tx.clone();
            let jobs = &jobs;
            scope.spawn(move || loop {
                let job = jobs.lock().unwrap().recv();
                let Ok((id, path)) = job else { return };
                if stop.load(Ordering::Relaxed) {
                    let _ = tx.send(Err("Проверка остановлена".into()));
                    return;
                }
                read(id, path, stop, index, &tx);
            });
        }
        drop(tx);
        let mut pending = vec![(0, root.to_path_buf())];
        let mut running = 0;
        while running > 0 || !pending.is_empty() {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            while running < workers * 2 {
                let Some(job) = pending.pop() else { break };
                send.send(job).map_err(|_| "Проверка остановлена")?;
                running += 1;
            }
            let batch = rx.recv().map_err(|_| "Проверка остановлена")??;
            if batch.done {
                running -= 1;
            }
            exes.extend(batch.exes);
            files += batch.files;
            let parent = batch.parent;
            if let Some(nodes) = tree.as_deref_mut() {
                nodes[parent].skipped += batch.skipped;
            }
            for child in batch.entries {
                let id = tree.as_ref().map_or(1, |nodes| nodes.len());
                if child.children.is_some() && child.cloud == 0 {
                    pending.push((id, batch.path.join(&*child.name)));
                }
                if let Some(nodes) = tree.as_deref_mut() {
                    nodes[parent].children.as_mut().unwrap().push(id);
                    nodes.push(child);
                }
            }
            // Show the first non-empty batch immediately. Throttle subsequent
            // progress messages even when hundreds of folders finish at once.
            if (first_files && files > 0 && (running > 0 || !pending.is_empty()))
                || timer.elapsed().as_millis() >= 160
            {
                first_files &= files == 0;
                event(files, &batch.path.to_string_lossy());
                timer = Instant::now();
            }
        }
        if stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        event(files, &root.to_string_lossy());
        Ok(exes)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parallel_and_serial_scans_agree() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        for n in 0..28 {
            let folder = root.join(format!("{n}/inner"));
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join(format!("Tool{n}.Exe")), b"exe").unwrap();
            fs::write(folder.join("data"), b"data").unwrap();
        }
        let stop = AtomicBool::new(false);
        for count in [1, 4] {
            let mut tree = vec![Node {
                children: Some(Box::default()),
                ..Node::default()
            }];
            let exes = collect(&root, &stop, |_, _| {}, Some(&mut tree), count).unwrap();
            assert_eq!(tree.len(), 113);
            assert_eq!(tree.iter().map(|n| n.bytes).sum::<u64>(), 196);
            assert_eq!(exes.len(), 28);
            assert_eq!(exes, collect(&root, &stop, |_, _| {}, None, count).unwrap());
            for (id, node) in tree.iter().enumerate().skip(1) {
                assert!(node.parent < id);
                assert!(tree[node.parent].children.as_ref().unwrap().contains(&id));
            }
        }
    }
}
