use serde::{Deserialize, Serialize};
pub mod cloud;
pub mod disk;
pub mod remnants;
pub mod removal;
pub mod startup;
pub mod tasks;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use walkdir::WalkDir;

#[derive(Clone, Debug)]
pub struct Root(pub String, pub PathBuf);

pub fn roots() -> Vec<Root> {
    let mut list = vec![];
    if let Some(local) = dirs::data_local_dir() {
        for (k, p) in [
            ("temp", "Temp"),
            ("logs", "CrashDumps"),
            ("graphics", "D3DSCache"),
            ("chrome", "Google/Chrome/User Data/Default/Cache"),
            ("edge", "Microsoft/Edge/User Data/Default/Cache"),
            (
                "brave",
                "BraveSoftware/Brave-Browser/User Data/Default/Cache",
            ),
        ] {
            list.push(Root(k.into(), local.join(p)));
        }
        if let Ok(profiles) = fs::read_dir(local.join("Mozilla/Firefox/Profiles")) {
            for p in profiles.flatten() {
                list.push(Root("firefox".into(), p.path().join("cache2")))
            }
        }
    }
    for (k, p) in [
        ("downloads", dirs::download_dir()),
        ("desktop", dirs::desktop_dir()),
        ("documents", dirs::document_dir()),
        ("pictures", dirs::picture_dir()),
        ("videos", dirs::video_dir()),
        ("music", dirs::audio_dir()),
    ] {
        if let Some(path) = p {
            list.push(Root(k.into(), path))
        }
    }
    list
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub path: PathBuf,
    pub kind: String,
    pub size: u64,
    pub modified: u64,
    pub group: Option<u32>,
    pub staged: Option<u64>,
}
#[derive(Default, Serialize)]
pub struct Report {
    pub folders: HashMap<String, PathBuf>,
    pub files: Vec<Item>,
    pub skipped: usize,
    pub limited: bool,
    pub checked: usize,
}
#[derive(Default, Serialize)]
pub struct Outcome {
    pub success: Vec<String>,
    pub failed: usize,
}

fn ordinary(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Reparse points, system, offline and recall-on-access files.
        if meta.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) != 0
            || (meta.is_file() && meta.file_attributes() & 4 != 0)
        {
            return false;
        }
    }
    !meta.is_symlink()
}
fn valid(path: &Path) -> bool {
    path.is_absolute()
        && !path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        && path
            .ancestors()
            .all(|p| fs::symlink_metadata(p).is_ok_and(|m| ordinary(&m)))
}
fn stamp(meta: &fs::Metadata) -> Option<u64> {
    Some(
        meta.modified()
            .ok()?
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_nanos() as u64,
    )
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64
}
fn matches_file(item: &Item, path: &Path) -> bool {
    valid(path)
        && fs::symlink_metadata(path)
            .is_ok_and(|m| m.is_file() && m.len() == item.size && stamp(&m) == Some(item.modified))
}
fn digest(item: &Item, stop: &AtomicBool) -> io::Result<[u8; 32]> {
    if !matches_file(item, &item.path) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut hash = Sha256::new();
    let mut f = fs::File::open(&item.path)?;
    let mut buf = vec![0; 256 * 1024];
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err(io::ErrorKind::Interrupted.into());
        }
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(hash.finalize().into())
}
pub fn personal(k: &str) -> bool {
    matches!(
        k,
        "downloads" | "desktop" | "documents" | "pictures" | "videos" | "music"
    )
}
pub fn scan(
    roots: &[Root],
    days: u32,
    stop: &AtomicBool,
    mut event: impl FnMut(usize, &str),
) -> Result<Report, String> {
    let run = now();
    let mut out = Report::default();
    let mut sizes = HashMap::<u64, Vec<usize>>::new();
    let mut seen = HashSet::new();
    'outer: for Root(k, base) in roots {
        if !base.exists() {
            continue;
        }
        if !valid(base) || base.parent().is_none() {
            out.skipped += 1;
            continue;
        }
        if personal(k) {
            out.folders.insert(k.clone(), base.clone());
        }
        event(out.checked, k);
        for entry in WalkDir::new(base)
            .follow_links(false)
            .follow_root_links(false)
            .into_iter()
            .filter_entry(|e| {
                e.metadata().is_ok_and(|m| ordinary(&m))
                    && !(e.file_type().is_dir()
                        && matches!(
                            e.file_name().to_str(),
                            Some(".git" | "node_modules" | "CleanMyWindows.vault")
                        ))
            })
        {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            let Ok(e) = entry else {
                out.skipped += 1;
                continue;
            };
            if !e.file_type().is_file() {
                continue;
            }
            out.checked += 1;
            if out.checked % 250 == 0 {
                event(out.checked, k)
            }
            if out.files.len() >= 100_000 {
                out.limited = true;
                break 'outer;
            }
            let Ok(m) = e.metadata() else {
                out.skipped += 1;
                continue;
            };
            let Some(modified) = stamp(&m) else { continue };
            if m.len() == 0 || e.path().to_str().is_none() {
                continue;
            }
            if !personal(k)
                && run.saturating_sub(modified) < days.clamp(1, 365) as u64 * 86400_000_000_000
            {
                continue;
            }
            if !seen.insert(e.path().to_string_lossy().to_lowercase()) {
                continue;
            }
            let i = out.files.len();
            if personal(k) {
                sizes.entry(m.len()).or_default().push(i)
            }
            out.files.push(Item {
                id: format!("{run}-{i}"),
                path: e.into_path(),
                kind: k.clone(),
                size: m.len(),
                modified,
                group: None,
                staged: None,
            });
        }
    }
    let mut group = 0;
    for ids in sizes.values().filter(|v| v.len() > 1) {
        let mut hashes = HashMap::<[u8; 32], Vec<usize>>::new();
        for &i in ids {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            if group == 0 || i % 20 == 0 {
                event(out.checked, "hash")
            }
            match digest(&out.files[i], stop) {
                Ok(h) => hashes.entry(h).or_default().push(i),
                Err(_) => out.skipped += 1,
            }
        }
        for same in hashes.values().filter(|v| v.len() > 1) {
            group += 1;
            for &i in same {
                out.files[i].group = Some(group)
            }
        }
    }
    if stop.load(Ordering::Relaxed) {
        return Err("Проверка остановлена".into());
    }
    out.files.sort_by_key(|i| std::cmp::Reverse(i.size));
    Ok(out)
}

fn allowed(item: &Item, roots: &[Root]) -> bool {
    roots.iter().any(|Root(k, r)| {
        k == &item.kind && r.parent().is_some() && item.path.starts_with(r) && item.path != *r
    })
}
fn read_item(dir: &Path) -> Option<Item> {
    let meta = dir.join("item.json");
    if !valid(&meta) || fs::metadata(&meta).ok()?.len() > 65536 {
        return None;
    }
    let item: Item = serde_json::from_slice(&fs::read(&meta).ok()?).ok()?;
    (dir.file_name()?.to_str()? == item.id
        && item.staged.is_some()
        && matches_file(&item, &dir.join("content")))
    .then_some(item)
}
pub fn contents(base: &Path) -> Vec<Item> {
    if !valid(base) {
        return vec![];
    }
    let mut items: Vec<_> = fs::read_dir(base)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| read_item(&e.path()))
        .collect();
    items.sort_by_key(|i| std::cmp::Reverse(i.staged));
    items
}
// Native unlink, never a shell or Recycle Bin operation. A locked path
// or a path immediately recreated by an app must not be counted as gone.
pub fn delete_file(path: &Path) -> io::Result<()> {
    fs::remove_file(path)?;
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        _ => Err(io::Error::other("Файл всё ещё доступен или занят")),
    }
}
fn remove_one(item: &Item, base: &Path, roots: &[Root], action: &str) -> io::Result<()> {
    if action == "delete" {
        if item.staged.is_some()
            || !allowed(item, roots)
            || item.path.starts_with(base)
            || !matches_file(item, &item.path)
        {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        return delete_file(&item.path);
    }
    // Read-only compatibility with older releases: never create new entries.
    let bad = || io::Error::from(io::ErrorKind::InvalidInput);
    if item.id.is_empty()
        || !item.id.bytes().all(|b| b.is_ascii_digit() || b == b'-')
        || !valid(base)
    {
        return Err(bad());
    }
    let dir = base.join(&item.id);
    let meta = dir.join("item.json");
    let file = dir.join("content");
    let stored = read_item(&dir).ok_or_else(bad)?;
    if stored.path != item.path || stored.modified != item.modified || stored.size != item.size {
        return Err(bad());
    }
    match action {
        "restore"
            if allowed(item, roots)
                && valid(item.path.parent().ok_or_else(bad)?)
                && !item.path.try_exists()? =>
        {
            fs::hard_link(&file, &item.path)?;
            fs::remove_file(file)?
        }
        "purge" => delete_file(&file)?,
        _ => return Err(bad()),
    }
    let _ = fs::remove_file(meta);
    let _ = fs::remove_dir(dir);
    Ok(())
}
pub fn change(
    base: &Path,
    roots: &[Root],
    files: &mut Vec<Item>,
    ids: &HashSet<String>,
    action: &str,
) -> Outcome {
    let mut out = Outcome::default();
    let mut keep = HashSet::new();
    if action == "delete" {
        // Refuse to delete the last known member of a duplicate group.
        let mut survivors = HashSet::new();
        for item in files.iter().filter(|i| !ids.contains(&i.id)) {
            if let Some(g) = item.group {
                if allowed(item, roots) && matches_file(item, &item.path) {
                    survivors.insert(g);
                }
            }
        }
        for item in files.iter().filter(|i| ids.contains(&i.id)) {
            if let Some(g) = item.group {
                if !survivors.contains(&g)
                    && allowed(item, roots)
                    && matches_file(item, &item.path)
                    && survivors.insert(g)
                {
                    keep.insert(item.id.clone());
                }
            }
        }
    }
    files.retain(|i| {
        if !ids.contains(&i.id) || keep.contains(&i.id) {
            return true;
        }
        if remove_one(i, base, roots, action).is_ok() {
            out.success.push(i.id.clone());
            false
        } else {
            true
        }
    });
    out.failed = ids.len() - out.success.len();
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn setup() -> (tempfile::TempDir, Vec<Root>, PathBuf) {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        let user = dir.join("files");
        let vault = dir.join("vault");
        fs::create_dir(&user).unwrap();
        fs::create_dir(&vault).unwrap();
        (temp, vec![Root("downloads".into(), user)], vault)
    }
    fn run(r: &[Root]) -> Vec<Item> {
        scan(r, 7, &AtomicBool::new(false), |_, _| {})
            .unwrap()
            .files
    }
    fn all(v: &Path, r: &[Root], items: &mut Vec<Item>, action: &str) -> Outcome {
        let ids = items.iter().map(|i| i.id.clone()).collect();
        change(v, r, items, &ids, action)
    }
    #[test]
    fn duplicate_requires_equal_content_and_retains_one() {
        let (_t, r, v) = setup();
        for (name, data) in [("a", "abc"), ("b", "abc"), ("c", "xyz")] {
            fs::write(r[0].1.join(name), data).unwrap()
        }
        let mut items = run(&r);
        assert_eq!(items.iter().filter(|i| i.group.is_some()).count(), 2);
        assert_eq!(all(&v, &r, &mut items, "delete").success.len(), 2);
        assert_eq!(fs::read(&items[0].path).unwrap(), b"abc");
    }
    #[test]
    fn missing_copy_does_not_count_as_a_survivor() {
        let (_t, roots, base) = setup();
        for name in ["one", "two"] {
            fs::write(roots[0].1.join(name), "original").unwrap()
        }
        let mut files = run(&roots);
        fs::remove_file(&files[0].path).unwrap();
        assert_eq!(all(&base, &roots, &mut files, "delete").success.len(), 0);
        assert_eq!(fs::read(&files[1].path).unwrap(), b"original");
    }
    #[test]
    fn rejects_foreign_and_replaced_paths() {
        let (_t, r, v) = setup();
        let f = r[0].1.join("before");
        fs::write(&f, "file").unwrap();
        let mut files = run(&r);
        let outside = v.parent().unwrap().join("outside");
        fs::rename(&f, &outside).unwrap();
        files[0].path = outside.clone();
        assert_eq!(all(&v, &r, &mut files, "delete").failed, 1);
        assert_eq!(fs::read(outside).unwrap(), b"file");
    }
    #[test]
    fn minimum_size_is_resizable() {
        let cfg: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &cfg["app"]["windows"][0];
        assert_eq!(window["minWidth"], 960);
        assert_eq!(window["minHeight"], 640);
        assert_eq!(window["resizable"], true);
    }
    fn legacy_entry(r: &[Root], v: &Path) {
        let mut item = run(r).pop().unwrap();
        item.staged = Some(now());
        let d = v.join(&item.id);
        fs::create_dir(&d).unwrap();
        fs::write(d.join("item.json"), serde_json::to_vec(&item).unwrap()).unwrap();
        fs::rename(&item.path, d.join("content")).unwrap();
    }
    #[cfg(windows)]
    #[test]
    #[ignore = "requires an isolated Windows profile with a stable Recycle Bin"]
    fn delete_does_not_add_items_to_recycle_bin() {
        use windows_sys::Win32::UI::Shell::{SHQueryRecycleBinW, SHQUERYRBINFO};
        fn count() -> i64 {
            unsafe {
                let mut info: SHQUERYRBINFO = std::mem::zeroed();
                info.cbSize = std::mem::size_of::<SHQUERYRBINFO>() as u32;
                assert!(SHQueryRecycleBinW(std::ptr::null(), &mut info) >= 0);
                info.i64NumItems
            }
        }
        let (_tmp, roots, base) = setup();
        fs::remove_dir(&base).unwrap();
        let path = roots[0].1.join("cache.log");
        fs::write(&path, "test").unwrap();
        let before = count();
        assert_eq!(
            all(&base, &roots, &mut run(&roots), "delete").success.len(),
            1
        );
        assert_eq!(count(), before);
        assert!(!path.exists() && !base.exists());
    }
    #[test]
    fn deletes_immediately_without_creating_a_vault() {
        let (_t, r, v) = setup();
        fs::remove_dir(&v).unwrap();
        let p = r[0].1.join("only");
        fs::write(&p, "hello").unwrap();
        let mut files = run(&r);
        assert_eq!(all(&v, &r, &mut files, "stage").failed, 1);
        assert_eq!(all(&v, &r, &mut files, "delete").success.len(), 1);
        assert!(!v.exists() && !p.exists());
    }
    #[test]
    fn restore_preserves_existing_destination() {
        let (_t, r, v) = setup();
        let p = r[0].1.join("Фото.jpg");
        fs::write(&p, "hello").unwrap();
        legacy_entry(&r, &v);
        assert!(!p.exists());
        fs::write(&p, "new").unwrap();
        let mut saved = contents(&v);
        assert_eq!(all(&v, &r, &mut saved, "restore").failed, 1);
        assert_eq!(fs::read(&p).unwrap(), b"new");
        fs::remove_file(&p).unwrap();
        assert_eq!(all(&v, &r, &mut saved, "restore").success.len(), 1);
        assert_eq!(fs::read(&p).unwrap(), b"hello");
        assert!(contents(&v).is_empty());
    }
    #[test]
    fn purge_only_touches_staged_content() {
        let (_t, r, v) = setup();
        fs::write(r[0].1.join("x"), "hello").unwrap();
        let mut files = run(&r);
        assert_eq!(all(&v, &r, &mut files, "purge").failed, 1);
        legacy_entry(&r, &v);
        assert_eq!(all(&v, &r, &mut contents(&v), "purge").success.len(), 1);
        assert!(contents(&v).is_empty());
    }
    #[test]
    fn rejects_changed_files_and_unknown_identifiers() {
        let (_t, r, v) = setup();
        let p = r[0].1.join("x");
        fs::write(&p, "hello").unwrap();
        let mut files = run(&r);
        fs::write(&p, "changed").unwrap();
        assert_eq!(all(&v, &r, &mut files, "delete").failed, 1);
        assert_eq!(
            change(
                &v,
                &r,
                &mut files,
                &HashSet::from(["../x".into()]),
                "delete"
            )
            .failed,
            1
        );
        assert_eq!(fs::read(p).unwrap(), b"changed");
    }
    #[test]
    fn temp_age_and_cancellation() {
        let (_t, mut r, _v) = setup();
        r[0].0 = "temp".into();
        let p = r[0].1.join("test");
        fs::write(&p, "data").unwrap();
        assert!(run(&r).is_empty());
        fs::File::options()
            .write(true)
            .open(p)
            .unwrap()
            .set_modified(SystemTime::now() - std::time::Duration::from_secs(8 * 86400))
            .unwrap();
        assert_eq!(run(&r).len(), 1);
        assert!(scan(&r, 7, &AtomicBool::new(true), |_, _| {}).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn ignores_symlinks() {
        let (_t, r, v) = setup();
        let external = v.join("private");
        fs::write(&external, "personal").unwrap();
        std::os::unix::fs::symlink(&external, r[0].1.join("alias")).unwrap();
        assert!(run(&r).is_empty());
    }
}
