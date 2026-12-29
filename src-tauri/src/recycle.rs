use crate::{
    now,
    protection::{local_path, Rules},
    volumes, Outcome,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
const CHANGED: &str = "Содержимое корзины изменилось. Повторите проверку.";
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Item {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub drive: String,
    pub location: PathBuf,
    pub source: PathBuf,
    pub name: String,
    pub removed: u64,
    pub bytes: u64,
    pub folder: bool,
    #[serde(skip)]
    identity: Option<(u64, u64)>,
}
impl Item {
    pub(crate) fn verified(&self) -> bool {
        self.identity.is_some() && crate::valid(&self.location)
    }
    pub fn original(&self) -> PathBuf {
        self.source.join(&self.name)
    }
    fn allowed(&self, drive: &Path, rules: &Rules) -> bool {
        if !local_path(&self.location)
            || !local_path(&self.source)
            || !self.source.starts_with(drive)
            || self.name.contains(['\\', '/', ':'])
            || matches!(self.name.as_str(), "" | "." | "..")
            || rules.intersects(&self.location)
            || rules.intersects(&self.original())
            || self.removed == 0
        {
            return false;
        }
        let Some([bin, owner, data]) = self
            .location
            .strip_prefix(drive)
            .ok()
            .and_then(|p| p.to_str())
            .map(|p| p.split(['\\', '/']).collect::<Vec<_>>())
            .and_then(|v| <[&str; 3]>::try_from(v).ok())
        else {
            return false;
        };
        bin.eq_ignore_ascii_case("$Recycle.Bin")
            && owner.starts_with("S-")
            && owner[2..].bytes().all(|c| c.is_ascii_digit() || c == b'-')
            && data.starts_with("$R")
    }
}
#[derive(Default, Serialize, Deserialize, Clone)]
pub struct Review {
    pub rows: Vec<Item>,
    pub skipped: usize,
    #[serde(default, skip_serializing)]
    pub success: Vec<PathBuf>,
}
fn read_items(selected: &[Item]) -> Result<Review, String> {
    let input =
        serde_json::to_vec(&serde_json::json!({"selected":selected})).map_err(|_| CHANGED)?;
    let result = crate::native::query_input(include_str!("recycle.ps1"), 25, Some(input))?;
    serde_json::from_value(result).map_err(|_| "Не удалось прочитать содержимое корзины".into())
}

pub fn shell_items(selected: &[Item]) -> Result<Review, String> {
    let checked = read_items(selected)?;
    if selected.is_empty() {
        return Ok(checked);
    }
    #[cfg(windows)]
    {
        let expected = selected
            .iter()
            .map(|r| (r.location.clone(), r.identity))
            .collect::<HashMap<_, _>>();
        let mut matched = HashMap::new();
        for row in checked.rows {
            if let Some(Some(identity)) = expected.get(&row.location) {
                matched.insert(row.location, *identity);
            }
        }
        let attempted = crate::native::apartment(move || delete_selected(matched))?;
        let remaining = read_items(selected)?
            .rows
            .into_iter()
            .map(|r| r.location)
            .collect::<HashSet<_>>();
        Ok(Review {
            success: attempted
                .into_iter()
                .filter(|p| !remaining.contains(p) && matches!(p.try_exists(), Ok(false)))
                .collect(),
            ..Default::default()
        })
    }
    #[cfg(not(windows))]
    Err("Требуется Windows".into())
}

/// Queue only real Recycle Bin shell children. Deleting their physical $R
/// files directly would leave behind the bin's restore metadata.
#[cfg(windows)]
fn delete_selected(
    mut targets: HashMap<PathBuf, (u64, u64)>,
) -> windows::core::Result<Vec<PathBuf>> {
    use windows::Win32::{
        System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER},
        UI::Shell::{
            BHID_EnumItems, FOLDERID_RecycleBinFolder, FileOperation, IEnumShellItems,
            IFileOperation, IShellItem, SHGetKnownFolderItem, FOF_NO_CONNECTED_ELEMENTS, FOF_NO_UI,
            KF_FLAG_DEFAULT, SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_FILESYSPATH,
        },
    };
    let mut queued = Vec::new();
    if targets.is_empty() {
        return Ok(queued);
    }
    unsafe {
        let root: IShellItem =
            SHGetKnownFolderItem(&FOLDERID_RecycleBinFolder, KF_FLAG_DEFAULT, None)?;
        let children: IEnumShellItems = root.BindToHandler(None, &BHID_EnumItems)?;
        let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
        op.SetOperationFlags(FOF_NO_UI | FOF_NO_CONNECTED_ELEMENTS)?;
        while !targets.is_empty() {
            let mut slot = [None];
            children.Next(&mut slot, None)?;
            let [Some(child)] = slot else { break };
            let Some(path) = [SIGDN_FILESYSPATH, SIGDN_DESKTOPABSOLUTEPARSING]
                .into_iter()
                .find_map(|mode| {
                    let ptr = child.GetDisplayName(mode).ok()?;
                    let name = ptr.to_string().ok().map(PathBuf::from);
                    CoTaskMemFree(Some(ptr.0.cast()));
                    name.filter(|p| targets.contains_key(p))
                })
            else {
                continue;
            };
            if crate::valid(&path)
                && crate::removal::file_identity(&path) == targets.remove(&path)
                && op.DeleteItem(&child, None).is_ok()
            {
                queued.push(path);
            }
        }
        if !queued.is_empty() {
            // A batch can partially succeed. Recheck each path and the
            // namespace even when the operation reports a failure.
            let _ = op.PerformOperations();
        }
    }
    Ok(queued)
}

impl Review {
    pub fn bind(&mut self, volumes: &[volumes::Source], rules: &Rules) {
        let stamp = now();
        let mut keys = HashSet::new();
        let before = self.rows.len();
        self.rows.retain_mut(|row| {
            let Some(v) = volumes
                .iter()
                .find(|v| row.location.starts_with(&v.drive) && row.allowed(&v.drive, rules))
            else {
                return false;
            };
            if !keys.insert(row.location.clone()) {
                return false;
            }
            row.drive = v.id.clone();
            row.id = format!("{stamp}-{}", keys.len());
            row.identity = crate::removal::file_identity(&row.location);
            true
        });
        self.skipped += before - self.rows.len();
        self.rows.sort_by_key(|row| std::cmp::Reverse(row.removed));
    }
    pub fn request(&self, ids: &HashSet<String>, rules: &Rules) -> Result<Vec<Item>, String> {
        let mut devices = HashMap::new();
        let mut rows = Vec::new();
        if ids.is_empty() || ids.len() > 5000 {
            return Err(CHANGED.into());
        }
        for r in self.rows.iter().filter(|r| ids.contains(&r.id)) {
            if !devices.contains_key(&r.drive) {
                let source = volumes::resolve(&r.drive, &[])?;
                source.writable()?;
                devices.insert(&r.drive, source);
            }
            let drive = &devices[&r.drive].drive;
            if !r.allowed(drive, rules)
                || !crate::valid(&r.location)
                || r.identity.is_none()
                || crate::removal::file_identity(&r.location) != r.identity
            {
                return Err(CHANGED.into());
            }
            rows.push(r.clone())
        }
        if rows.len() != ids.len() {
            return Err(CHANGED.into());
        }
        Ok(rows)
    }
    pub fn confirm(&mut self, items: &[Item], gone: Vec<PathBuf>) -> Outcome {
        let paths = gone.into_iter().collect::<HashSet<_>>();
        let mut result = Outcome::default();
        for row in items {
            if paths.contains(&row.location) && matches!(row.location.try_exists(), Ok(false)) {
                result.success.push(row.id.clone());
            } else {
                result.errors.insert(row.id.clone(), "unconfirmed");
            }
        }
        result.failed = result.errors.len();
        self.rows.retain(|r| !result.success.contains(&r.id));
        result
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duplicate_display_names_are_not_selection_ids() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let make = |id: &str| Item {
            id: id.into(),
            drive: "local".into(),
            location: root
                .join("$Recycle.Bin")
                .join("S-1-2")
                .join(format!("$R{id}.zip")),
            source: root.join(id),
            name: "similar.zip".into(),
            removed: 1,
            bytes: 4,
            folder: false,
            identity: None,
        };
        let a = make("one");
        let b = make("two");
        let mut invalid = a.clone();
        assert!(a.allowed(&root, &Rules::default()));
        invalid.location = root.join("other");
        assert!(!invalid.allowed(&root, &Rules::default()));
        let mut review = Review {
            rows: vec![a.clone(), b.clone()],
            ..Default::default()
        };
        assert!(review
            .request(&HashSet::from(["fake".into()]), &Rules::default())
            .is_err());
        let res = review.confirm(std::slice::from_ref(&a), vec![a.location.clone()]);
        assert_eq!(res.success, vec!["one"]);
        assert_eq!(review.rows, vec![b]);
    }
}
