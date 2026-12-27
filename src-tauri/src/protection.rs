// Exclusions can only restrict an existing operation. They never grant access.
// Use component boundaries (including for paths such as "Game" and "Game 2").
use crate::{now, valid};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Component, Path, PathBuf},
};

pub const LOCKED: &str = "Защищено правилом исключения";
const DAMAGED: &str = "Не удалось прочитать исключения. Изменения заблокированы.";
const WRITE: &str = "Не удалось сохранить исключения";
const INVALID: &str = "Выберите существующий локальный файл или папку";
const MAX: usize = 2048;

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Rule {
    pub id: String,
    pub label: String,
    pub paths: Vec<PathBuf>,
    pub product: Option<String>,
    #[serde(default)]
    pub session: bool,
}
fn normalized(p: &Path) -> PathBuf {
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

impl Rule {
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
            || rules
                .iter()
                .any(|r| r.session || r.id.is_empty() || r.paths.iter().any(|p| !local_path(p)))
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
        let mut entries = self.current(path)?.entries;
        if entries.len() >= MAX {
            return Err("Достигнут лимит исключений".into());
        }
        if let Some(old) = entries.iter_mut().find(|r| {
            r.product == new.product && r.label.to_lowercase() == new.label.to_lowercase()
        }) {
            if !new.session {
                *old = new;
            }
        } else {
            entries.push(new)
        }
        if entries.iter().any(|r| !r.session) {
            Self::persist(path, &entries)?
        }
        *self = Self::build(entries);
        Ok(())
    }
    pub fn remove(&mut self, path: &Path, id: &str) -> Result<(), String> {
        let mut entries = self.current(path)?.entries;
        let i = entries
            .iter()
            .position(|r| r.id == id)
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
    fn reject_relative_or_parent_paths() {
        assert!(!local_path(Path::new("tmp/dir")));
        let dir = tempfile::tempdir().unwrap();
        assert!(Rule::path(&dir.path().join("../sibling"), false).is_err())
    }
}
