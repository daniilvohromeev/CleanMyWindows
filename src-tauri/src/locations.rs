//! Read-only navigation. The WebView can move only through an enumerated
//! child or back through this session's own trail. It never submits a path.
//! A view opened from a review cannot be converted into a picker.
use crate::{
    cloud, now, ordinary,
    protection::{local_path, Rules},
    removal::file_identity,
    stamp, timestamp, valid, volumes,
};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

const STALE: &str = "Папка изменилась. Откройте её ещё раз.";
const DENIED: &str = "Папка недоступна";
const LIMIT: usize = 20000;
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    View,
    Folder,
    Cloud,
    Save,
    Import,
}
#[derive(Clone)]
struct Anchor {
    path: PathBuf,
    key: (u64, u64),
}
impl Anchor {
    fn open(path: &Path, mode: Mode, rules: &Rules) -> Option<Self> {
        if !local_path(path)
            || rules.covers(path)
            || !path.is_dir()
            || !(valid(path)
                || matches!(mode, Mode::View | Mode::Cloud) && cloud::accounts::allowed_root(path))
        {
            return None;
        }
        Some(Self {
            path: path.to_owned(),
            key: file_identity(path)?,
        })
    }
    fn check(&self, mode: Mode, rules: &Rules) -> Result<(), String> {
        if Self::open(&self.path, mode, rules).is_some_and(|r| r.key == self.key) {
            Ok(())
        } else {
            Err(STALE.into())
        }
    }
}
#[derive(Clone, Serialize)]
pub struct Row {
    name: String,
    folder: bool,
    drive: bool,
    path: PathBuf,
    bytes: u64,
    time: Option<u64>,
    focus: bool,
    #[serde(skip)]
    key: Option<(u64, u64)>,
    #[serde(skip)]
    modified: Option<u64>,
}
#[derive(Clone, Serialize)]
pub struct Page {
    pub token: String,
    path: Option<PathBuf>,
    back: bool,
    rows: Vec<Row>,
    skipped: usize,
    limited: bool,
    pub selectable: bool,
}
pub struct Session {
    mode: Mode,
    trail: Vec<Anchor>,
    focus: Option<PathBuf>,
    page: Page,
}
impl Session {
    pub fn view(path: &Path, focus: Option<PathBuf>, rules: &Rules) -> Result<Self, String> {
        let root = Anchor::open(path, Mode::View, rules).ok_or(DENIED)?;
        Self::start(Mode::View, vec![root], focus, rules)
    }
    pub fn picker(mode: Mode, rules: &Rules) -> Result<Self, String> {
        if mode == Mode::View {
            return Err(DENIED.into());
        }
        Self::start(mode, Vec::new(), None, rules)
    }
    fn start(
        mode: Mode,
        trail: Vec<Anchor>,
        focus: Option<PathBuf>,
        rules: &Rules,
    ) -> Result<Self, String> {
        let page = Self::read(mode, &trail, focus.as_deref(), rules)?;
        Ok(Self {
            mode,
            trail,
            focus,
            page,
        })
    }
    pub fn page(&self) -> Page {
        self.page.clone()
    }
    pub fn matches(&self, token: &str) -> bool {
        !token.is_empty() && self.page.token == token
    }
    pub fn navigate(
        &mut self,
        token: &str,
        id: Option<usize>,
        rules: &Rules,
    ) -> Result<Page, String> {
        if !self.matches(token) {
            return Err(STALE.into());
        }
        let mut next = self.trail.clone();
        if let Some(id) = id {
            if let Some(current) = next.last() {
                current.check(self.mode, rules)?;
            }
            let item = self.page.rows.get(id).filter(|r| r.folder).ok_or(STALE)?;
            let dir = Anchor::open(&item.path, self.mode, rules)
                .filter(|d| Some(d.key) == item.key)
                .ok_or(STALE)?;
            if next.len() >= 256 || next.iter().any(|d| d.key == dir.key) {
                return Err(DENIED.into());
            }
            next.push(dir);
        } else if self.page.back {
            next.pop();
        } else {
            return Err(DENIED.into());
        }
        let page = Self::read(self.mode, &next, self.focus.as_deref(), rules)?;
        self.page = page;
        self.trail = next;
        Ok(self.page())
    }
    fn read(
        mode: Mode,
        trail: &[Anchor],
        focus: Option<&Path>,
        rules: &Rules,
    ) -> Result<Page, String> {
        let mut page = Page {
            token: now().to_string(),
            path: None,
            back: trail.len() > usize::from(mode == Mode::View),
            rows: vec![],
            skipped: 0,
            limited: false,
            selectable: false,
        };
        let Some(dir) = trail.last() else {
            let folders = [
                dirs::desktop_dir(),
                dirs::download_dir(),
                dirs::document_dir(),
                dirs::picture_dir(),
                dirs::home_dir(),
            ];
            for path in folders
                .into_iter()
                .flatten()
                .chain(volumes::list().into_iter().map(|d| d.root))
            {
                if page.rows.iter().any(|r| r.path == path) {
                    continue;
                }
                let Some(anchor) = Anchor::open(&path, mode, rules) else {
                    continue;
                };
                page.rows.push(Row {
                    name: path
                        .file_name()
                        .unwrap_or(path.as_os_str())
                        .to_string_lossy()
                        .into(),
                    drive: path.parent().is_none(),
                    path,
                    folder: true,
                    bytes: 0,
                    time: None,
                    key: Some(anchor.key),
                    modified: None,
                    focus: false,
                });
            }
            return Ok(page);
        };
        dir.check(mode, rules)?;
        page.path = Some(dir.path.clone());
        page.selectable =
            matches!(mode, Mode::Folder | Mode::Cloud | Mode::Save) && dir.path.parent().is_some();
        let cloud_dir = !valid(&dir.path);
        for item in fs::read_dir(&dir.path).map_err(|_| DENIED)? {
            if page.rows.len() >= LIMIT {
                page.limited = true;
                break;
            }
            let Ok(entry) = item else {
                page.skipped += 1;
                continue;
            };
            let path = entry.path();
            if rules.covers(&path) || !local_path(&path) {
                page.skipped += 1;
                continue;
            }
            let Ok(m) = entry.metadata() else {
                page.skipped += 1;
                continue;
            };
            let folder = m.is_dir();
            if !folder
                && mode != Mode::View
                && !(mode == Mode::Import
                    && path
                        .extension()
                        .is_some_and(|e| e.eq_ignore_ascii_case("json"))
                    && m.len() <= 65536)
            {
                continue;
            }
            if !(ordinary(&m)
                || matches!(mode, Mode::View | Mode::Cloud)
                    && (if folder {
                        cloud::accounts::allowed_root(&path)
                    } else {
                        cloud::placeholder(&path)
                    }))
            {
                page.skipped += 1;
                continue;
            }
            let key = if folder || mode == Mode::Import {
                let Some(id) = file_identity(&path) else {
                    page.skipped += 1;
                    continue;
                };
                Some(id)
            } else {
                None
            };
            page.rows.push(Row {
                name: entry.file_name().to_string_lossy().into(),
                folder,
                drive: false,
                bytes: if folder { 0 } else { m.len() },
                time: timestamp(m.modified()),
                modified: stamp(&m),
                focus: focus == Some(&path),
                key,
                path,
            });
        }
        if cloud_dir && !cloud::accounts::allowed_root(&dir.path) {
            return Err(STALE.into());
        }
        dir.check(mode, rules)?;
        page.rows
            .sort_by_cached_key(|r| (!r.focus, !r.folder, r.name.to_lowercase()));
        Ok(page)
    }
    pub fn selected_dir(&self, token: &str, mode: Mode, rules: &Rules) -> Result<PathBuf, String> {
        if !self.matches(token) || self.mode != mode || !self.page.selectable {
            return Err(STALE.into());
        }
        let dir = self.trail.last().ok_or(STALE)?;
        dir.check(mode, rules)?;
        Ok(dir.path.clone())
    }
    /// Return a handle, never the contents of a client configuration file,
    /// to the native Google account connector.
    pub fn import_file(&self, token: &str, id: usize, rules: &Rules) -> Result<fs::File, String> {
        if !self.matches(token) || self.mode != Mode::Import {
            return Err(STALE.into());
        }
        self.trail.last().ok_or(STALE)?.check(self.mode, rules)?;
        let item = self
            .page
            .rows
            .get(id)
            .filter(|r| !r.folder && r.key.is_some())
            .ok_or(STALE)?;
        if !valid(&item.path) || rules.covers(&item.path) || item.bytes > 65536 {
            return Err(STALE.into());
        }
        let mut opt = fs::OpenOptions::new();
        opt.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::{
                FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ,
            };
            opt.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .share_mode(FILE_SHARE_READ);
        }
        let file = opt.open(&item.path).map_err(|_| STALE)?;
        let meta = file.metadata().map_err(|_| STALE)?;
        if !ordinary(&meta)
            || !meta.is_file()
            || meta.len() != item.bytes
            || stamp(&meta) != item.modified
            || crate::physical(&file).ok() != item.key
        {
            return Err(STALE.into());
        }
        Ok(file)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn location_is_scoped_and_rejects_replaced_folders() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        fs::create_dir(root.join("child")).unwrap();
        fs::write(root.join("review.txt"), "test").unwrap();
        let rules = Rules::default();
        let mut session = Session::view(&root, Some(root.join("review.txt")), &rules).unwrap();
        let p = session.page();
        assert!(p.rows[0].focus);
        assert!(session.navigate(&p.token, None, &rules).is_err());
        assert!(session.selected_dir(&p.token, Mode::Save, &rules).is_err());
        assert!(session.navigate(&p.token, Some(0), &rules).is_err());
        let next = session.navigate(&p.token, Some(1), &rules).unwrap();
        assert!(next.back);
        assert!(session.navigate(&p.token, None, &rules).is_err());
        let p = session.navigate(&next.token, None, &rules).unwrap();
        fs::rename(root.join("child"), root.join("before")).unwrap();
        fs::create_dir(root.join("child")).unwrap();
        assert!(session.navigate(&p.token, Some(1), &rules).is_err());
    }
    #[test]
    fn picker_is_bound_to_the_mode_and_the_reviewed_file() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        fs::write(base.join("config.json"), b"{}").unwrap();
        fs::write(base.join("config.exe"), b"{}").unwrap();
        fs::write(base.join("large.json"), vec![1; 65537]).unwrap();
        let rules = Rules::default();
        let root = Anchor::open(&base, Mode::Import, &rules).unwrap();
        let s = Session::start(Mode::Import, vec![root.clone()], None, &rules).unwrap();
        assert_eq!(s.page.rows.len(), 1);
        assert!(s.import_file(&s.page.token, 0, &rules).is_ok());
        fs::write(base.join("config.json"), b"null").unwrap();
        assert!(s.import_file(&s.page.token, 0, &rules).is_err());
        let folder = Session::start(Mode::Folder, vec![root], None, &rules).unwrap();
        assert_eq!(
            folder
                .selected_dir(&folder.page.token, Mode::Folder, &rules)
                .unwrap(),
            base
        );
        assert!(folder
            .selected_dir(&folder.page.token, Mode::Save, &rules)
            .is_err());
        assert!(folder.import_file(&folder.page.token, 0, &rules).is_err());
    }
}
