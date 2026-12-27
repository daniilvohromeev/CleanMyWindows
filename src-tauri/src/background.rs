use crate::{
    protection::{local_path, Rules},
    removal, valid,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
};
const STALE: &str = "Состав заданий изменился. Обновите список.";
#[derive(Debug, Default, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Item {
    id: String,
    kind: String,
    name: String,
    path: PathBuf,
    state: String,
    start: String,
    service: String,
    package: String,
    dependencies: Option<Vec<String>>,
    dependents: Option<Vec<String>>,
    enabled: Option<bool>,
    product: Option<String>,
    publisher: Option<String>,
}
#[derive(Default, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Inventory {
    items: Vec<Item>,
    issues: Vec<String>,
    excluded: HashMap<String, usize>,
    packages: bool,
    controls: bool,
}
#[derive(Serialize, Clone)]
pub struct Action {
    id: String,
    name: String,
    path: PathBuf,
    folder: String,
    enable: bool,
}
fn reviewable(row: &Item, rules: &Rules) -> bool {
    row.kind == "task"
        && row.package.is_empty()
        && row.enabled.is_some()
        && matches!(
            (row.enabled, row.state.as_str()),
            (Some(true), "Ready") | (Some(false), "Disabled")
        )
        && row.id.len() == 64
        && row.id.bytes().all(|b| b.is_ascii_hexdigit())
        && !row.name.is_empty()
        && !row.name.contains(['\\', '/'])
        && row.start.starts_with('\\')
        && row.start.ends_with('\\')
        && !row.start.to_ascii_lowercase().starts_with("\\microsoft\\")
        && local_path(&row.path)
        && row
            .path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
        && valid(&row.path)
        && row.path.is_file()
        && !rules.covers(&row.path)
        && !row.product.as_ref().is_some_and(|p| rules.product("", p))
}
impl Inventory {
    pub fn bind(&mut self, apps: &[removal::Product], rules: &Rules) {
        let mut ids = HashSet::new();
        for row in &mut self.items {
            let app = removal::product_for(&row.path, apps);
            row.product = app.map(|a| a.name.clone());
            row.publisher = app
                .filter(|a| !a.publisher.is_empty())
                .map(|a| a.publisher.clone());
            if !self.controls
                || app.is_some_and(|a| !a.block.is_empty() || rules.product(&a.id, &a.name))
                || !reviewable(row, rules)
                || !ids.insert(row.id.clone())
            {
                row.id.clear();
                row.enabled = None;
            }
        }
    }
    pub fn folder(&self, index: usize) -> Result<&Path, String> {
        let row = self.items.get(index).ok_or(STALE)?;
        if !local_path(&row.path) || !valid(&row.path) || !row.path.is_file() {
            return Err(STALE.into());
        }
        row.path.parent().ok_or_else(|| STALE.into())
    }
    // A snapshot is consumed before dispatch. A partial failure can never
    // cause a second change with a stale review.
    pub fn take_actions(
        &mut self,
        ids: &[String],
        enable: bool,
        rules: &Rules,
    ) -> Result<Vec<Action>, String> {
        if ids.is_empty()
            || ids.len() > 100
            || ids.iter().collect::<HashSet<_>>().len() != ids.len()
        {
            return Err(STALE.into());
        }
        let mut actions = vec![];
        for id in ids {
            let row = self.items.iter().find(|r| &r.id == id).ok_or(STALE)?;
            if !self.controls || !reviewable(row, rules) || row.enabled != Some(!enable) {
                return Err(STALE.into());
            }
            actions.push(Action {
                id: id.clone(),
                name: row.name.clone(),
                folder: row.start.clone(),
                path: row.path.clone(),
                enable,
            });
        }
        for r in &mut self.items {
            if ids.contains(&r.id) {
                r.enabled = None;
                r.id.clear();
            }
        }
        Ok(actions)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_ordinary_tasks_can_change_once() {
        let d = tempfile::tempdir().unwrap();
        let exe = d.path().canonicalize().unwrap().join("Monitor.exe");
        std::fs::write(&exe, b"fixture").unwrap();
        let task = Item {
            name: "Editor".into(),
            kind: "task".into(),
            id: "a".repeat(64),
            state: "Ready".into(),
            enabled: Some(true),
            start: "\\Studio\\".into(),
            path: exe.clone(),
            ..Default::default()
        };
        let ids = [task.id.clone()];
        let base = Inventory {
            items: vec![task.clone()],
            controls: true,
            ..Default::default()
        };
        let rules = Rules::default();
        for bad in [
            Item {
                kind: "service".into(),
                ..task.clone()
            },
            Item {
                start: "\\Microsoft\\Windows\\".into(),
                ..task.clone()
            },
            Item {
                package: "packaged".into(),
                ..task.clone()
            },
            Item {
                state: "Running".into(),
                ..task.clone()
            },
            Item {
                enabled: None,
                ..task.clone()
            },
        ] {
            let mut list = Inventory {
                items: vec![bad],
                ..base.clone()
            };
            list.bind(&[], &rules);
            assert!(list.take_actions(&ids, false, &rules).is_err())
        }
        let mut list = base.clone();
        list.bind(&[], &rules);
        assert!(list.take_actions(&ids, true, &rules).is_err());
        assert!(list
            .take_actions(&[ids[0].clone(), ids[0].clone()], false, &rules)
            .is_err());
        assert_eq!(list.take_actions(&ids, false, &rules).unwrap().len(), 1);
        assert!(list.take_actions(&ids, false, &rules).is_err());
        std::fs::remove_file(exe).unwrap();
        assert!(base.clone().take_actions(&ids, false, &rules).is_err());
        assert!(base.folder(0).is_err());
    }
}
