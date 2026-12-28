// Display-only local manifest data. All changes still go through Ollama's API.
use super::{valid, Model};
use crate::protection::{local_path, Rules};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};

const MANIFEST_LIMIT: u64 = 1024 * 1024;
#[derive(Serialize, Default)]
pub struct Usage {
    count: usize,
    bytes: u64,
    shared: usize,
    shared_bytes: u64,
    incomplete: bool,
}

fn digest(input: &[u8]) -> String {
    Sha256::digest(input)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn path(root: &Path, model: &Model) -> Option<PathBuf> {
    if !valid(model)
        || model.name.to_ascii_lowercase().contains("cloud")
        || !local_path(root)
        || !crate::valid(root)
    {
        return None;
    }
    let (name, tag) = model.name.split_once(':')?;
    let (ns, name) = name.split_once('/').unwrap_or(("library", name));
    if [ns, name, tag]
        .iter()
        .any(|s| s.is_empty() || s.ends_with('.') || s.contains(['/', ':']))
    {
        return None;
    }
    Some(
        root.join("manifests/registry.ollama.ai")
            .join(ns)
            .join(name)
            .join(tag),
    )
}

fn read(root: &Path, model: &Model) -> Option<Value> {
    let file = path(root, model)?;
    if !crate::valid(&file)
        || !file
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= MANIFEST_LIMIT)
    {
        return None;
    }
    let mut bytes = Vec::new();
    std::fs::File::open(file)
        .ok()?
        .take(MANIFEST_LIMIT + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > MANIFEST_LIMIT || digest(&bytes) != model.digest {
        return None;
    }
    let parsed: Value = serde_json::from_slice(&bytes).ok()?;
    if !parsed["remote_host"].is_null()
        || !parsed["remote_model"].is_null()
        || !parsed["manifests"].is_null()
    {
        return None;
    }
    Some(parsed)
}
fn blob<'a>(root: &Path, entry: &'a Value) -> Option<(&'a str, u64)> {
    let id = entry["digest"].as_str()?.strip_prefix("sha256:")?;
    if id.len() != 64 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let bytes = entry["size"].as_u64()?;
    let path = root.join("blobs").join(format!("sha256-{id}"));
    (crate::valid(&path)
        && path
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() == bytes))
    .then_some((id, bytes))
}
pub(super) fn local_model(root: &Path, model: &Model) -> bool {
    if model.name.contains('/') || model.size < 1024 * 1024 {
        return false;
    }
    read(root, model).is_some_and(|v| {
        v["layers"].as_array().is_some_and(|items| {
            items.iter().any(|e| {
                e["mediaType"] == "application/vnd.ollama.image.model"
                    && blob(root, e).is_some_and(|(_, size)| size >= 1024 * 1024)
            })
        })
    })
}
type Layers = HashMap<String, u64>;
fn manifest(root: &Path, model: &Model) -> Option<Layers> {
    let data = read(root, model)?;
    let layers = data["layers"].as_array()?;
    if layers.is_empty() || layers.len() > 512 {
        return None;
    }
    let mut files = Layers::new();
    for entry in layers {
        let (id, bytes) = blob(root, entry)?;
        files.insert(id.to_ascii_lowercase(), bytes);
    }
    Some(files)
}
pub fn compare(root: &Path, models: &[Model], rules: &Rules) -> BTreeMap<String, Usage> {
    let mut output = BTreeMap::new();
    if rules.intersects(root) || rules.product("", "Ollama") || models.len() > 2048 {
        return output;
    }
    let mut seen = HashSet::new();
    let mut refs: HashMap<String, usize> = HashMap::new();
    let mut all = Vec::new();
    let mut records = 0;
    for m in models {
        if !seen.insert(m.name.to_ascii_lowercase()) {
            return output;
        }
        let Some(files) = manifest(root, m) else {
            continue;
        };
        records += files.len();
        if records > 32768 {
            return output;
        }
        for id in files.keys() {
            *refs.entry(id.clone()).or_default() += 1;
        }
        all.push((m, files));
    }
    let incomplete = all.len() != models.len();
    for (m, files) in all {
        let mut usage = Usage {
            incomplete,
            ..Default::default()
        };
        for (id, bytes) in files {
            usage.count += 1;
            usage.bytes = usage.bytes.saturating_add(bytes);
            if refs[&id] > 1 {
                usage.shared += 1;
                usage.shared_bytes = usage.shared_bytes.saturating_add(bytes);
            }
        }
        output.insert(m.name.clone(), usage);
    }
    output
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    #[test]
    fn only_observed_layers_with_matching_files_are_shared() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        fs::create_dir(base.join("blobs")).unwrap();
        let make = |name: &str, ids: &[&str]| {
            let mut layers = vec![];
            for id in ids {
                let key = digest(id.as_bytes());
                fs::write(
                    base.join("blobs").join(format!("sha256-{key}")),
                    id.as_bytes(),
                )
                .unwrap();
                layers.push(json!({"digest":format!("sha256:{key}"),"size":id.len()}));
            }
            let bytes = serde_json::to_vec(&json!({"layers":layers})).unwrap();
            let model = Model {
                name: name.into(),
                digest: digest(&bytes),
                size: 1,
                details: Default::default(),
                active: false,
                shared: false,
                size_vram: None,
            };
            let p = path(&base, &model).unwrap();
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, bytes).unwrap();
            model
        };
        let a = make("sample:q4", &["shared", "shared", "a"]);
        let b = make("studio/sample:q8", &["shared", "different"]);
        let mut bad = a.clone();
        bad.name = "sample:missing".into();
        let list = [a, b, bad];
        let found = compare(&base, &list, &Rules::default());
        let meta = &found["sample:q4"];
        assert_eq!(
            (meta.bytes, meta.count, meta.shared, meta.shared_bytes),
            (7, 2, 1, 6)
        );
        assert!(meta.incomplete);
        assert_eq!(found["studio/sample:q8"].bytes, 15);
        assert!(!found.contains_key("sample:missing"));
        fs::write(path(&base, &list[0]).unwrap(), b"{}").unwrap();
        assert_eq!(
            compare(&base, &list, &Rules::default())["studio/sample:q8"].shared,
            0
        );
        let mut updated = Rules::default();
        updated
            .add(
                &base.join("rules.json"),
                crate::protection::Rule::path(&base.join("blobs"), false).unwrap(),
            )
            .unwrap();
        assert!(compare(&base, &list, &updated).is_empty());
    }
}
