pub mod background;
pub mod catalog;
pub mod cleanup;
pub mod library;
pub mod locations;
pub mod media;
pub mod models;
pub mod monitor;
pub mod native;
pub mod online;
pub mod recycle;
pub mod resources;
pub mod screens;
pub mod software;
pub mod upkeep;
pub mod volumes;
pub mod window_size;
pub mod windows_update;
pub mod winget;
use serde::{Deserialize, Serialize};
pub mod browser;
pub mod cloud;
pub mod privacy;
pub mod profile;
pub mod protection;
use protection::Rules;
pub mod disk;
pub mod remnants;
pub mod removable;
pub mod removal;
pub mod shell;
pub mod startup;
pub mod tasks;
pub mod terminal;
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
    cleanup::sources("smart", false, &HashSet::new(), &Rules::default()).roots
}
pub const BATCH: usize = 100_000;
pub fn batch_limit(previous: Option<usize>, current: usize) -> usize {
    match previous {
        Some(n) if n == current && n >= BATCH => n.saturating_add(BATCH),
        _ => BATCH,
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Item {
    #[serde(default)]
    pub locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accessed: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub known: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloud: Option<cloud::CloudInfo>,
    pub id: String,
    pub path: PathBuf,
    pub kind: String,
    pub size: u64,
    pub modified: u64,
    pub group: Option<u32>,
    #[serde(skip)]
    hash: Option<[u8; 32]>,
    pub staged: Option<u64>,
}
#[derive(Default, Serialize)]
pub struct Report {
    pub sync: Option<cloud::accounts::Account>,
    pub recycle: Option<u64>,
    pub attachments: Option<u64>,
    pub partial_mail: bool,
    pub quick: bool,
    pub disabled: Vec<String>,
    pub limit: usize,
    pub source: Option<volumes::Source>,
    pub folders: HashMap<String, PathBuf>,
    pub files: Vec<Item>,
    pub skipped: usize,
    pub limited: bool,
    pub checked: usize,
    pub coverage: Vec<Coverage>,
}
#[derive(Default, Serialize)]
pub struct Outcome {
    pub volumes: Vec<upkeep::Change>,
    pub before: Option<u64>,
    pub after: Option<u64>,
    pub success: Vec<String>,
    pub pending: Vec<String>,
    pub confirmed: HashMap<String, u64>,
    pub failed: usize,
    pub errors: HashMap<String, &'static str>,
}

#[derive(Default, Serialize)]
pub struct Coverage {
    pub kind: String,
    pub path: PathBuf,
    pub status: &'static str,
    pub checked: usize,
    pub skipped: usize,
    pub excluded: usize,
    pub candidates: usize,
}

#[cfg(unix)]
fn physical(file: &fs::File) -> io::Result<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    file.metadata().map(|m| (m.dev(), m.ino()))
}
#[cfg(windows)]
fn physical(file: &fs::File) -> io::Result<(u64, u64)> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let id = ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64;
    if id == 0 {
        return Err(io::Error::other("File identity unavailable"));
    }
    Ok((info.dwVolumeSerialNumber as u64, id))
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
fn timestamp(t: io::Result<SystemTime>) -> Option<u64> {
    u64::try_from(t.ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis()).ok()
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
pub fn snapshot_valid(item: &Item) -> bool {
    matches_file(item, &item.path)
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
        "location" | "downloads" | "desktop" | "documents" | "pictures" | "videos" | "music"
    )
}
pub fn scan(
    roots: &[Root],
    days: u32,
    stop: &AtomicBool,
    event: impl FnMut(usize, &str),
) -> Result<Report, String> {
    scan_with(roots, days, stop, &Rules::default(), event)
}
pub fn scan_with(
    roots: &[Root],
    days: u32,
    stop: &AtomicBool,
    rules: &Rules,
    event: impl FnMut(usize, &str),
) -> Result<Report, String> {
    scan_batch(roots, days, stop, rules, BATCH, event)
}
fn known_location(locations: &[(&str, PathBuf)], path: &Path) -> Option<String> {
    let p = protection::normalized(path);
    let mut matched = locations.iter().filter(|(_, r)| p.starts_with(r));
    let (label, best) = matched.next()?;
    // A redirected known folder may be the child of another known folder.
    // Equal roots are ambiguous and cannot guide automatic preservation.
    if matched.any(|(_, r)| r == best) {
        None
    } else {
        Some((*label).to_owned())
    }
}
pub fn scan_batch(
    roots: &[Root],
    days: u32,
    stop: &AtomicBool,
    rules: &Rules,
    limit: usize,
    mut event: impl FnMut(usize, &str),
) -> Result<Report, String> {
    scan_observed(roots, days, stop, rules, limit, |count, kind, _, _| {
        event(count, kind)
    })
}

// A unit is an enumerated root or the final comparison pass, not an
// estimate of elapsed time. The file counter remains a separate metric.
pub(crate) fn scan_observed(
    roots: &[Root],
    days: u32,
    stop: &AtomicBool,
    rules: &Rules,
    limit: usize,
    mut event: impl FnMut(usize, &str, usize, usize),
) -> Result<Report, String> {
    let run = now();
    let mut out = Report {
        limit,
        ..Default::default()
    };
    let running = cleanup::running();
    let mut locations = [
        ("documents", dirs::document_dir()),
        ("downloads", dirs::download_dir()),
        ("pictures", dirs::picture_dir()),
        ("desktop", dirs::desktop_dir()),
    ]
    .into_iter()
    .filter_map(|(k, p)| {
        p.filter(|p| p.parent().is_some())
            .map(|p| (k, protection::normalized(&p)))
    })
    .collect::<Vec<_>>();
    locations.sort_by_key(|(_, p)| std::cmp::Reverse(p.components().count()));
    let receipts = if roots
        .iter()
        .any(|r| matches!(r.0.as_str(), "location" | "downloads"))
    {
        browser::load_receipts()
    } else {
        Default::default()
    };
    let mut sizes = HashMap::<u64, Vec<usize>>::new();
    let mut seen = HashSet::new();
    let policy = disk::Policy::new();
    let stages = roots.len() + usize::from(roots.iter().any(|r| personal(&r.0)));
    for (index, Root(k, base)) in roots.iter().enumerate() {
        let rules = rules.for_scope(protection::module(k));
        let anchor = volumes::anchor(base);
        let mut row = Coverage {
            kind: k.clone(),
            path: base.clone(),
            status: "complete",
            ..Coverage::default()
        };
        if out.limited {
            row.status = "limit";
            out.coverage.push(row);
            continue;
        }
        if rules.covers(base) {
            row.status = "excluded";
            row.excluded = 1;
            out.coverage.push(row);
            continue;
        }
        if matches!(base.try_exists(), Ok(false)) {
            row.status = "absent";
            out.coverage.push(row);
            continue;
        }
        if !valid(base) || !base.is_dir() || (base.parent().is_none() && k != "location") {
            row.status = "denied";
            row.skipped = 1;
            out.coverage.push(row);
            out.skipped += 1;
            continue;
        }
        if personal(k) {
            out.folders.insert(k.clone(), base.clone());
        }
        event(out.checked, k, index, stages);
        let mut walk = WalkDir::new(base)
            .follow_links(false)
            .follow_root_links(false)
            .into_iter();
        while let Some(entry) = walk.next() {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            let Ok(e) = entry else {
                if entry.as_ref().is_err_and(|e| e.depth() == 0) {
                    row.status = "denied"
                }
                row.skipped += 1;
                continue;
            };
            let Ok(m) = e.metadata() else {
                row.skipped += 1;
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            };
            let protected = k == "location"
                && (e.file_type().is_file()
                    || e.depth() == 1
                        && base == &anchor
                        && e.file_name().to_string_lossy().to_lowercase() != "users")
                && policy.check(&anchor, e.path()).is_some();
            if protected
                || !ordinary(&m)
                || !cleanup::outside_private_data(k, base, e.path())
                || rules.covers(e.path())
                || e.file_type().is_dir()
                    && matches!(
                        e.file_name().to_str(),
                        Some(".git" | "node_modules" | "CleanMyWindows.vault")
                    )
            {
                row.excluded += 1;
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            }
            if !e.file_type().is_file() {
                continue;
            }
            row.checked += 1;
            out.checked += 1;
            if out.checked.is_multiple_of(250) {
                event(out.checked, k, index, stages)
            }
            let Some(modified) = stamp(&m) else {
                row.skipped += 1;
                continue;
            };
            if !cleanup::allowed(k, e.path()) || (!personal(k) && m.permissions().readonly()) {
                row.excluded += 1;
                continue;
            }
            if m.len() == 0 || e.path().to_str().is_none() {
                continue;
            }
            if !personal(k)
                && run.saturating_sub(modified) < days.clamp(1, 365) as u64 * 86_400_000_000_000
            {
                continue;
            }
            if !seen.insert(e.path().to_string_lossy().to_lowercase()) {
                continue;
            }
            let i = out.files.len();
            if i >= limit {
                out.limited = true;
                row.status = "limit";
                break;
            }
            row.candidates += 1;
            if personal(k) {
                sizes.entry(m.len()).or_default().push(i)
            }
            out.files.push(Item {
                created: timestamp(m.created()),
                accessed: timestamp(m.accessed()),
                origin: browser::origin(&receipts, e.path(), &m),
                known: if k == "location" {
                    known_location(&locations, e.path())
                } else {
                    None
                },
                locked: cleanup::locked(k, &running),
                profile: cleanup::profile(k, base),
                cloud: None,
                id: format!("{run}-{i}"),
                path: e.into_path(),
                kind: k.clone(),
                size: m.len(),
                modified,
                group: None,
                hash: None,
                staged: None,
            });
        }
        if row.skipped > 0 && row.status == "complete" {
            row.status = "partial"
        }
        out.skipped += row.skipped;
        out.coverage.push(row);
    }
    let mut group = 0;
    for ids in sizes.values().filter(|v| v.len() > 1) {
        let mut hashes = HashMap::<[u8; 32], Vec<usize>>::new();
        let mut distinct = HashSet::new();
        for &i in ids {
            if stop.load(Ordering::Relaxed) {
                return Err("Проверка остановлена".into());
            }
            if group == 0 || i % 20 == 0 {
                event(out.checked, "hash", roots.len(), stages)
            }
            let item = &out.files[i];
            let checked = fs::File::open(&item.path)
                .and_then(|f| physical(&f))
                .and_then(|id| {
                    if !distinct.insert(id) {
                        return Ok(None);
                    }
                    digest(item, stop).map(Some)
                });
            match checked {
                Ok(Some(h)) => {
                    out.files[i].hash = Some(h);
                    hashes.entry(h).or_default().push(i)
                }
                Ok(None) => {}
                Err(_) => {
                    out.skipped += 1;
                    if let Some(row) = out
                        .coverage
                        .iter_mut()
                        .find(|r| item.path.starts_with(&r.path))
                    {
                        if row.status == "complete" {
                            row.status = "partial"
                        }
                        row.skipped += 1;
                    }
                }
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
        k == &item.kind
            && (r.parent().is_some() || k == "location")
            && item.path.starts_with(r)
            && item.path != *r
            && cleanup::outside_private_data(k, r, &item.path)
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
    change_with(base, roots, files, ids, action, &Rules::default())
}

pub fn change_with(
    base: &Path,
    roots: &[Root],
    files: &mut Vec<Item>,
    ids: &HashSet<String>,
    action: &str,
    rules: &Rules,
) -> Outcome {
    change_at(base, roots, files, ids, action, rules, None)
}
pub fn change_at(
    base: &Path,
    roots: &[Root],
    files: &mut Vec<Item>,
    ids: &HashSet<String>,
    action: &str,
    rules: &Rules,
    source: Option<&volumes::Source>,
) -> Outcome {
    change_observed(
        base,
        roots,
        files,
        ids,
        action,
        rules,
        FileBatch {
            source,
            observe: |_: &Item, _: bool| {},
        },
    )
}

/// Optional per-item feedback for the window. Keep all verification,
/// deletion order and failure handling identical to the CLI.
pub struct FileBatch<'a, F> {
    pub source: Option<&'a volumes::Source>,
    pub observe: F,
}
pub fn change_observed<F: FnMut(&Item, bool)>(
    base: &Path,
    roots: &[Root],
    files: &mut Vec<Item>,
    ids: &HashSet<String>,
    action: &str,
    rules: &Rules,
    batch: FileBatch<'_, F>,
) -> Outcome {
    let FileBatch {
        source,
        mut observe,
    } = batch;
    let mut out = Outcome::default();
    let running = cleanup::running();
    let policy = disk::Policy::new();
    let mut skipped = HashMap::<String, &'static str>::new();
    if action == "delete" {
        let mut groups = HashMap::<u32, Vec<&Item>>::new();
        for item in files.iter() {
            if let Some(g) = item.group {
                groups.entry(g).or_default().push(item);
            }
        }
        for group in groups.values() {
            if !group.iter().any(|i| ids.contains(&i.id)) {
                continue;
            }
            // Revalidate both sides of each duplicate decision. A timestamp and
            // length do not establish that an independent copy still exists.
            let mut verified = Vec::new();
            for &i in group {
                if rules.covers_kind(&i.kind, &i.path)
                    || !allowed(i, roots)
                    || !matches_file(i, &i.path)
                {
                    continue;
                }
                let Ok(id) = fs::File::open(&i.path).and_then(|f| physical(&f)) else {
                    continue;
                };
                if i.hash
                    .is_some_and(|h| digest(i, &AtomicBool::new(false)).ok() == Some(h))
                {
                    verified.push((i, id));
                }
            }
            let all_selected = group.iter().all(|i| ids.contains(&i.id));
            let survivor = verified
                .iter()
                .find(|(i, _)| !ids.contains(&i.id) || all_selected);
            for &item in group.iter().filter(|i| ids.contains(&i.id)) {
                let Some((_, key)) = verified.iter().find(|(i, _)| item.id == i.id) else {
                    skipped.insert(item.id.clone(), "changed");
                    continue;
                };
                if !survivor.is_some_and(|(other, keep)| *keep != *key && other.hash == item.hash) {
                    skipped.insert(item.id.clone(), "last_copy");
                }
            }
        }
    }
    files.retain(|i| {
        if !ids.contains(&i.id) {
            return true;
        }
        let err = if action == "delete"
            && (!cleanup::allowed(&i.kind, &i.path)
                || i.locked
                || cleanup::locked(&i.kind, &running))
        {
            Some("running")
        } else if i.kind == "location"
            && !source.is_some_and(|s| i.path.starts_with(&s.root) && s.writable().is_ok())
        {
            Some("drive")
        } else if rules.covers_kind(&i.kind, &i.path)
            || (i.kind == "location" && policy.check(&volumes::anchor(&i.path), &i.path).is_some())
        {
            Some("protected")
        } else if let Some(&v) = skipped.get(&i.id) {
            Some(v)
        } else if action == "delete" && !matches_file(i, &i.path) {
            Some("changed")
        } else {
            match remove_one(i, base, roots, action) {
                Ok(()) => None,
                Err(e) => Some(match e.kind() {
                    io::ErrorKind::PermissionDenied => "denied",
                    io::ErrorKind::InvalidInput => "changed",
                    io::ErrorKind::NotFound => "missing",
                    _ => "busy",
                }),
            }
        };
        observe(i, err.is_none());
        if let Some(code) = err {
            out.errors.insert(i.id.clone(), code);
            true
        } else {
            out.success.push(i.id.clone());
            false
        }
    });
    out.failed = ids.len().saturating_sub(out.success.len());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn redirected_known_folders_do_not_depend_on_case_or_verbatim_prefix() {
        let mut roots = vec![
            ("pictures", PathBuf::from("documents/photos")),
            ("documents", PathBuf::from("documents")),
        ];
        assert_eq!(
            known_location(&roots, Path::new("Documents/Photos/frame.jpeg")).as_deref(),
            Some("pictures")
        );
        assert!(known_location(&roots, Path::new("Documents2/data.zip")).is_none());
        roots.push(("downloads", PathBuf::from("documents")));
        assert!(known_location(&roots, Path::new("Documents/files.zip")).is_none());
        #[cfg(windows)]
        assert_eq!(
            known_location(
                &[("documents", PathBuf::from(r"c:\docs"))],
                Path::new(r"\\?\C:\Docs\data.zip")
            )
            .as_deref(),
            Some("documents")
        );
    }
    #[test]
    fn limit_counts_only_candidates_and_can_extend_without_duplicates() {
        let (_d, r, _) = setup();
        for (i, name) in ["a", "b", "c", "d"].iter().enumerate() {
            fs::write(r[0].1.join(name), vec![1u8; i]).unwrap();
        }
        let pass = |limit| {
            scan_batch(
                &r,
                1,
                &AtomicBool::new(false),
                &Rules::default(),
                limit,
                |_, _| {},
            )
            .unwrap()
        };
        let first = pass(2);
        assert!(first.limited);
        assert_eq!(first.coverage[0].candidates, 2);
        assert_eq!(first.coverage[0].status, "limit");
        let all = pass(3);
        assert_eq!(all.checked, 4);
        assert!(!all.limited);
        assert_eq!(
            all.files
                .iter()
                .map(|f| &f.path)
                .collect::<HashSet<_>>()
                .len(),
            3
        );
        assert_eq!(batch_limit(Some(100_000), 100_000), 200_000);
        assert_eq!(batch_limit(Some(100_001), 100_000), 100_000);
    }
    #[test]
    fn empty_missing_and_unreadable_roots_are_not_equivalent() {
        let (_d, mut r, _) = setup();
        let root = &r[0].1.clone();
        r.push(Root("downloads".into(), root.join("missing")));
        // A path that cannot be opened as a directory.
        let file = root.join("plain");
        fs::write(&file, b"").unwrap();
        r.push(Root("downloads".into(), file));
        let out = scan(&r, 1, &AtomicBool::new(false), |_, _| {}).unwrap();
        assert_eq!(
            out.coverage.iter().map(|r| r.status).collect::<Vec<_>>(),
            ["complete", "absent", "denied"]
        );
        assert!(out.files.is_empty());
    }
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
    fn progress_distinguishes_completed_work_from_a_verified_deletion() {
        let (_d, roots, vault) = setup();
        for (name, data) in [("keep", "a"), ("remove", "bb"), ("changed", "ccc")] {
            fs::write(roots[0].1.join(name), data).unwrap();
        }
        let mut stages = Vec::new();
        let mut files = scan_observed(
            &roots,
            7,
            &AtomicBool::new(false),
            &Rules::default(),
            100,
            |n, kind, i, total| {
                stages.push((n, kind.to_owned(), i, total));
            },
        )
        .unwrap()
        .files;
        assert_eq!(stages[0], (0, "downloads".into(), 0, 2));
        assert_eq!(files.len(), 3);
        fs::write(roots[0].1.join("changed"), "different").unwrap();
        let ids = files
            .iter()
            .filter(|i| !i.path.ends_with("keep"))
            .map(|i| i.id.clone())
            .collect();
        let mut log = Vec::new();
        let result = change_observed(
            &vault,
            &roots,
            &mut files,
            &ids,
            "delete",
            &Rules::default(),
            FileBatch {
                source: None,
                observe: |item: &Item, ok| log.push((item.id.clone(), ok)),
            },
        );
        assert_eq!(log.len(), 2);
        assert!(log
            .iter()
            .all(|(id, done)| ids.contains(id) && *done == result.success.contains(id)));
        assert_eq!(result.failed, 1);
        assert_eq!(result.success.len(), 1);
        assert!(roots[0].1.join("keep").is_file());
        assert!(roots[0].1.join("changed").is_file());
        assert!(!roots[0].1.join("remove").exists());
    }
    #[test]
    fn minimum_size_is_resizable() {
        let cfg: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &cfg["app"]["windows"][0];
        assert_eq!(window["minWidth"], 960);
        assert_eq!(window["minHeight"], 880);
        assert_eq!(window["width"], 1200);
        assert_eq!(window["height"], 900);
        assert!(window["height"].as_u64().unwrap() >= window["minHeight"].as_u64().unwrap());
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

#[cfg(test)]
mod safety_tests {
    use super::*;
    fn scan_paths(d: &Path, rules: &Rules) -> (Vec<Root>, Report) {
        let roots = vec![Root("documents".into(), d.into())];
        let report = scan_with(&roots, 1, &AtomicBool::new(false), rules, |_, _| {}).unwrap();
        (roots, report)
    }
    #[test]
    fn surviving_copy_replaced_without_timestamp_or_length_change() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        for n in ["A", "B"] {
            fs::write(base.join(n), b"same").unwrap()
        }
        let (r, mut report) = scan_paths(&base, &Rules::default());
        let target = report.files[0].path.clone();
        let other = &report.files[1].path;
        let modified = fs::metadata(other).unwrap().modified().unwrap();
        fs::write(other, b"diff").unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(other)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        let ids = HashSet::from([report.files[0].id.clone()]);
        let out = change(&base.join("unused"), &r, &mut report.files, &ids, "delete");
        assert!(out.success.is_empty() && target.is_file())
    }
    #[test]
    fn hard_links_are_not_independent_duplicates() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        fs::write(base.join("one"), b"1234").unwrap();
        fs::hard_link(base.join("one"), base.join("link")).unwrap();
        let (_, report) = scan_paths(&base, &Rules::default());
        assert_eq!(report.files.len(), 2);
        assert!(report.files.iter().all(|f| f.group.is_none()));
    }
    #[test]
    fn rules_apply_to_old_selections_and_ancestor_tickets() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let folder = base.join("Example");
        fs::create_dir(&folder).unwrap();
        let path = folder.join("mine.txt");
        fs::write(&path, "keep").unwrap();
        let mut rules = Rules::default();
        let (roots, mut report) = scan_paths(&base, &rules);
        let mut tree = disk::Tree::scan(&base, &AtomicBool::new(false), |_, _| {}).unwrap();
        let home = tree.home();
        let ticket = tree
            .prepare_delete(&home.token, home.rows[0].id)
            .unwrap()
            .ticket;
        rules
            .add(
                &base.join("cfg.json"),
                protection::Rule::path(&path, true).unwrap(),
            )
            .unwrap();
        tree.rules(rules.clone());
        assert!(tree.delete(&home.token, &ticket).is_err());
        let ids = HashSet::from([report.files[0].id.clone()]);
        let deleted = change_with(
            &base.join("unused"),
            &roots,
            &mut report.files,
            &ids,
            "delete",
            &rules,
        );
        assert_eq!(deleted.failed, 1);
        assert_eq!(scan_paths(&base, &rules).1.coverage[0].excluded, 1);
        assert!(path.exists());
    }
}
