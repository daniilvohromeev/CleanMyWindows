// Exclusions can only restrict an existing operation. They never grant access.
// Use component boundaries (including for paths such as "Game" and "Game 2").
use crate::{now, valid};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs, io,
    path::{Component, Path, PathBuf},
};

pub const LOCKED: &str = "Защищено правилом исключения";
const DAMAGED: &str = "Не удалось прочитать исключения. Изменения заблокированы.";
const WRITE: &str = "Не удалось сохранить исключения";
const INVALID: &str = "Выберите существующий локальный файл или папку";
const MAX: usize = 2048;

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Eq)]
pub struct Rule {
    pub id: String,
    pub label: String,
    pub paths: Vec<PathBuf>,
    pub product: Option<String>,
    #[serde(default)]
    pub session: bool,
    #[serde(default)]
    pub scope: String,
    #[serde(default)]
    pub version: Option<String>,
}
pub(crate) fn normalized(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s).to_lowercase())
}

pub fn local_path(path: &Path) -> bool {
    if !path.is_absolute()
        || path.components().any(|c| matches!(c, Component::ParentDir))
        || path.to_str().is_none()
    {
        return false;
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        if !matches!(path.components().next(),Some(Component::Prefix(prefix)) if matches!(prefix.kind(),Prefix::Disk(_)|Prefix::VerbatimDisk(_)))
        {
            return false;
        }
        if path.components().any(|p|matches!(p,Component::Normal(s) if s.to_string_lossy().contains(':')||s.to_string_lossy().ends_with([' ','.']))){return false}
    }
    true
}

pub fn module(kind: &str) -> &'static str {
    if kind == "cloud" {
        "cloud"
    } else if crate::personal(kind) {
        "files"
    } else if crate::cleanup::browser(kind) {
        "privacy"
    } else {
        "clean"
    }
}
fn scope_ok(scope: &str) -> bool {
    matches!(
        scope,
        "" | "clean"
            | "privacy"
            | "files"
            | "cloud"
            | "apps"
            | "updates"
            | "resources"
            | "lost"
            | "space"
            | "mail"
            | "browser"
    )
}
impl Rule {
    pub fn scoped(mut self, scope: &str) -> Result<Self, String> {
        if !scope_ok(scope) {
            return Err(INVALID.into());
        }
        self.scope = scope.into();
        Ok(self)
    }
    pub fn applies(&self, scope: &str) -> bool {
        self.scope.is_empty() || self.scope == scope
    }

    pub fn path(path: &Path, session: bool) -> Result<Self, String> {
        if !local_path(path) || !valid(path) {
            return Err(INVALID.into());
        }
        let mut paths = vec![path.to_owned()];
        if let Ok(p) = path.canonicalize() {
            if normalized(path) != normalized(&p) {
                paths.push(p)
            }
        }
        Ok(Self {
            id: now().to_string(),
            label: path.display().to_string(),
            paths,
            product: None,
            scope: String::new(),
            version: None,
            session,
        })
    }
    pub fn app(id: &str, name: &str, paths: Vec<PathBuf>, session: bool) -> Self {
        Self {
            id: now().to_string(),
            label: name.into(),
            paths: paths
                .into_iter()
                .filter(|p| local_path(p) && p.parent().is_some())
                .collect(),
            product: Some(id.into()),
            scope: String::new(),
            version: None,
            session,
        }
    }
}
#[derive(Clone, Default)]
pub struct Rules {
    entries: Vec<Rule>,
    keys: Vec<PathBuf>,
}
impl Rules {
    fn build(entries: Vec<Rule>) -> Self {
        let keys = entries
            .iter()
            .flat_map(|r| r.paths.iter())
            .map(|p| normalized(p))
            .collect();
        Self { entries, keys }
    }
    pub fn for_scope(&self, scope: &str) -> Self {
        Self::build(
            self.entries
                .iter()
                .filter(|r| r.applies(scope))
                .cloned()
                .collect(),
        )
    }
    pub fn covers_kind(&self, kind: &str, path: &Path) -> bool {
        if self.keys.is_empty() {
            return false;
        }
        let p = normalized(path);
        self.entries.iter().any(|r| {
            r.applies(module(kind)) && r.paths.iter().any(|k| p.starts_with(normalized(k)))
        })
    }
    pub fn list(&self) -> &[Rule] {
        &self.entries
    }
    pub fn covers(&self, path: &Path) -> bool {
        if self.keys.is_empty() {
            return false;
        }
        let path = normalized(path);
        self.keys.iter().any(|p| path.starts_with(p))
    }
    pub fn intersects(&self, path: &Path) -> bool {
        if self.keys.is_empty() {
            return false;
        }
        let path = normalized(path);
        self.keys
            .iter()
            .any(|p| path.starts_with(p) || p.starts_with(&path))
    }
    pub fn product(&self, id: &str, name: &str) -> bool {
        self.entries.iter().any(|r| {
            r.product.as_deref() == Some(id)
                || r.product.is_some() && r.label.to_lowercase() == name.to_lowercase()
        })
    }
    pub fn app_names(&self) -> impl Iterator<Item = &str> {
        self.entries
            .iter()
            .filter(|r| r.product.is_some())
            .map(|r| r.label.as_str())
    }
    pub fn config() -> Result<PathBuf, String> {
        dirs::data_local_dir()
            .map(|p| p.join("CleanMyWindows").join("exclusions.json"))
            .ok_or_else(|| DAMAGED.into())
    }
    pub fn read(path: &Path) -> Result<Self, String> {
        let meta = match fs::symlink_metadata(path) {
            Ok(m) => m,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(_) => return Err(DAMAGED.into()),
        };
        if !meta.is_file() || meta.len() > 16 * 1024 * 1024 || !valid(path) {
            return Err(DAMAGED.into());
        }
        let rules: Vec<Rule> =
            serde_json::from_slice(&fs::read(path).map_err(|_| DAMAGED)?).map_err(|_| DAMAGED)?;
        if rules.len() > MAX
            || rules.iter().any(|r| {
                r.session
                    || !scope_ok(&r.scope)
                    || r.id.is_empty()
                    || r.paths.iter().any(|p| !local_path(p))
            })
        {
            return Err(DAMAGED.into());
        }
        Ok(Self::build(rules))
    }
    // Read persistent rules again before mutations, including when another
    // instance added a rule after the file list was built.
    pub fn current(&self, path: &Path) -> Result<Self, String> {
        let mut rules = Self::read(path)?.entries;
        rules.extend(self.entries.iter().filter(|r| r.session).cloned());
        Ok(Self::build(rules))
    }
    /// Serialize changes from the GUI and CLI. Always reload the latest
    /// persisted rules inside this lease before computing an update.
    pub fn edit_guard(path: &Path) -> Result<fs::File, String> {
        let parent = path.parent().ok_or(WRITE)?;
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|_| WRITE)?
        }
        let lock = path.with_extension("lock");
        if !valid(parent) || lock.try_exists().unwrap_or(true) && (!valid(&lock) || !lock.is_file())
        {
            return Err(WRITE.into());
        }
        let file = fs::File::options()
            .create(true)
            .append(true)
            .read(true)
            .open(lock)
            .map_err(|_| WRITE)?;
        file.try_lock()
            .map_err(|_| "Список исключений изменяется в другом окне")?;
        Ok(file)
    }
    fn persist(path: &Path, entries: &[Rule]) -> Result<(), String> {
        let parent = path.parent().ok_or(WRITE)?;
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|_| WRITE)?
        }
        if !valid(parent) {
            return Err(WRITE.into());
        }
        let temp = parent.join(format!("exclusions-{}.tmp", now()));
        let mut file = fs::File::create_new(&temp).map_err(|_| WRITE)?;
        let stored: Vec<_> = entries.iter().filter(|r| !r.session).collect();
        let data = serde_json::to_vec(&stored).map_err(|_| WRITE)?;
        use std::io::Write;
        let result = if data.len() > 16 * 1024 * 1024 {
            Err(io::Error::other(WRITE))
        } else {
            file.write_all(&data)
                .and_then(|_| file.sync_all())
                .and_then(|_| {
                    drop(file);
                    fs::rename(&temp, path)
                })
        };
        if result.is_err() {
            let _ = fs::remove_file(temp);
            return Err(WRITE.into());
        }
        Ok(())
    }
    pub fn add(&mut self, path: &Path, new: Rule) -> Result<(), String> {
        self.add_many(path, vec![new])
    }
    pub fn add_many(&mut self, path: &Path, items: Vec<Rule>) -> Result<(), String> {
        if items.is_empty() || items.len() > MAX {
            return Err(INVALID.into());
        }
        let _guard = Self::edit_guard(path)?;
        let mut entries = self.current(path)?.entries;
        let mut persist = false;
        for mut new in items {
            if !scope_ok(&new.scope) {
                return Err(INVALID.into());
            }
            if let Some(old) = entries.iter_mut().find(|r| {
                r.scope == new.scope
                    && r.version == new.version
                    && r.product == new.product
                    && r.label.to_lowercase() == new.label.to_lowercase()
            }) {
                if !new.session {
                    new.id.clone_from(&old.id);
                    *old = new;
                    persist = true;
                }
            } else {
                if entries.len() >= MAX {
                    return Err("Достигнут лимит исключений".into());
                }
                if entries.iter().any(|e| e.id == new.id) {
                    new.id = format!("{}-{}-{}", new.id, entries.len(), now())
                }
                persist |= !new.session;
                entries.push(new);
            }
        }
        if persist {
            Self::persist(path, &entries)?
        }
        *self = Self::build(entries);
        Ok(())
    }
    pub fn reset(&mut self, path: &Path, ids: &HashSet<String>) -> Result<(), String> {
        let _guard = Self::edit_guard(path)?;
        let mut entries = self.current(path)?.entries;
        if ids.is_empty() || entries.iter().filter(|e| ids.contains(&e.id)).count() != ids.len() {
            return Err("Обновите список исключений".into());
        }
        let persist = entries.iter().any(|e| !e.session && ids.contains(&e.id));
        entries.retain(|e| !ids.contains(&e.id));
        if persist {
            Self::persist(path, &entries)?
        }
        *self = Self::build(entries);
        Ok(())
    }
    pub fn remove(&mut self, path: &Path, id: &str) -> Result<(), String> {
        let expected = self
            .entries
            .iter()
            .find(|r| r.id == id)
            .ok_or("Обновите список исключений")?
            .clone();
        self.remove_if_equal(path, &expected)
    }
    pub fn remove_if_equal(&mut self, path: &Path, expected: &Rule) -> Result<(), String> {
        let _guard = Self::edit_guard(path)?;
        let mut entries = self.current(path)?.entries;
        let i = entries
            .iter()
            .position(|r| r == expected)
            .ok_or("Обновите список исключений")?;
        if !entries.remove(i).session {
            Self::persist(path, &entries)?
        }
        *self = Self::build(entries);
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protected_roots_survive_restart_and_session_does_not() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let file = root.join("cfg/rules.json");
        let p = root.join("Games/One");
        fs::create_dir_all(&p).unwrap();
        let mut rules = Rules::default();
        rules.add(&file, Rule::path(&p, false).unwrap()).unwrap();
        let stored = Rules::read(&file).unwrap();
        assert!(stored.covers(&p.join("abc")));
        assert!(stored.intersects(&root.join("Games")));
        assert!(!stored.covers(&root.join("Games")));
        assert!(!stored.intersects(&root.join("Games/OneMore")));
        let id = stored.entries[0].id.clone();
        rules
            .add(&file, Rule::app("app", "Tool", vec![], true))
            .unwrap();
        assert!(rules.product("app", "Tool"));
        assert!(!Rules::read(&file).unwrap().product("app", "Tool"));
        rules.remove(&file, &id).unwrap();
        assert!(!Rules::read(&file).unwrap().covers(&p));
        assert!(rules.current(&file).unwrap().product("app", "Tool"));
        fs::write(&file, b"{bad").unwrap();
        assert!(rules.current(&file).is_err());
    }
    #[test]
    fn scoped_batch_and_snapshot_reset() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let file = base.join("rules.json");
        let mut rules = Rules::default();
        let a = Rule::path(&base, false).unwrap().scoped("clean").unwrap();
        let id = a.id.clone();
        let b = Rule::path(&base, true).unwrap().scoped("cloud").unwrap();
        rules.add_many(&file, vec![a, b]).unwrap();
        assert!(rules.covers_kind("code", &base));
        assert!(!rules.covers_kind("downloads", &base));
        assert!(rules.for_scope("cloud").covers(&base));
        assert!(!rules.for_scope("files").covers(&base));
        rules.add(&file, Rule::path(&base, false).unwrap()).unwrap();
        rules.reset(&file, &HashSet::from([id])).unwrap();
        assert!(rules.covers_kind("downloads", &base));
        assert!(rules.covers_kind("edge", &base));
        assert_eq!(rules.list().len(), 2);
        assert_eq!(Rules::read(&file).unwrap().list().len(), 1);
    }
    #[test]
    fn accepts_legacy_rules_and_serializes_competing_writers() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let p = base.join("exclusions.json");
        let value = serde_json::json!([{"id":"prior","label":"Earlier","paths":[base],"product":null,"session":false}]);
        fs::write(&p, value.to_string()).unwrap();
        let mut a = Rules::read(&p).unwrap();
        let mut b = Rules::read(&p).unwrap();
        assert!(a.covers_kind("downloads", &base.join("data")));
        let guard = Rules::edit_guard(&p).unwrap();
        assert!(a.add(&p, Rule::app("app", "Code", vec![], false)).is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), value.to_string());
        drop(guard);
        a.add(&p, Rule::app("app", "Code", vec![], false)).unwrap();
        b.add(&p, Rule::app("tool", "Studio", vec![], false))
            .unwrap();
        assert_eq!(Rules::read(&p).unwrap().list().len(), 3);
    }
    #[test]
    fn reject_relative_or_parent_paths() {
        assert!(!local_path(Path::new("tmp/dir")));
        let dir = tempfile::tempdir().unwrap();
        assert!(Rule::path(&dir.path().join("../sibling"), false).is_err())
    }
}
