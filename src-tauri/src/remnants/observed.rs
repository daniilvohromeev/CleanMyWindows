// Prior observation can explain a matching folder or registry key. It is
// insufficient authority to remove shared machine data or registry entries.
use super::{fingerprint, protected, valid, Evidence, Found, HashSet, Path};
use crate::removal::Product;
use serde::Serialize;

#[derive(Serialize)]
pub struct Prior {
    pub app: String,
    pub source: &'static str,
    pub path: String,
}
fn mark(source: &str, location: &str) -> String {
    use sha2::{Digest, Sha256};
    format!(
        "v2:{}",
        Sha256::digest(format!("{}|{}", source, location.to_lowercase()).as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    )
}
fn valid_label(name: &str) -> bool {
    name.chars().count() >= 5
        && name.chars().count() < 180
        && !protected(name)
        && !name.starts_with('.')
        && !name.ends_with(['.', ' '])
        && !name.contains(['\\', '/', ':', '*', '?', '"'])
}
pub(super) fn observe(app: &Product, state: &mut HashSet<String>) {
    if !app.block.is_empty() || !valid_label(&app.name) {
        return;
    }
    if let Some(dir) = std::env::var_os("ProgramData") {
        let root = std::path::PathBuf::from(dir).join(&app.name);
        if valid(&root) && root.is_dir() {
            state.insert(mark("shared", &root.to_string_lossy()));
        }
    }
    #[cfg(windows)]
    for (tag, hive) in [("HKLM", &winreg::HKLM), ("HKCU", &winreg::HKCU)] {
        for folder in [r"Software", r"Software\WOW6432Node"] {
            let path = format!("{}\\{}", folder, app.name);
            if hive.open_subkey(&path).is_ok() {
                state.insert(mark(tag, &path));
            }
        }
    }
}
fn eligible(e: &Evidence, source: &str, label: &str, path: &str) -> bool {
    valid_label(label)
        && !e.blocked(label)
        && e.previous.contains(&fingerprint(label))
        && e.previous.contains(&mark(source, path))
}
fn shared(data: &mut Found, e: &Evidence, base: &Path) {
    if !valid(base) {
        return;
    }
    let Ok(entries) = std::fs::read_dir(base) else {
        return;
    };
    for f in entries.flatten().take(20000) {
        let dir = f.path();
        let Some(name) = dir.file_name().and_then(|v| v.to_str()) else {
            continue;
        };
        if eligible(e, "shared", name, &dir.to_string_lossy()) && valid(&dir) && dir.is_dir() {
            data.prior.push(Prior {
                app: name.into(),
                source: "ProgramData",
                path: dir.to_string_lossy().into(),
            })
        }
    }
}
pub(super) fn inspect(data: &mut Found, e: &Evidence) {
    if !e.previous.iter().any(|k| k.starts_with("v2:")) {
        return;
    }
    if let Some(base) = std::env::var_os("ProgramData") {
        shared(data, e, Path::new(&base))
    }
    #[cfg(windows)]
    for (tag, hive) in [("HKLM", &winreg::HKLM), ("HKCU", &winreg::HKCU)] {
        for folder in [r"Software", r"Software\WOW6432Node"] {
            let Ok(branch) = hive.open_subkey(folder) else {
                continue;
            };
            for name in branch.enum_keys().flatten().take(20000) {
                let path = format!("{folder}\\{name}");
                if eligible(e, tag, &name, &path) {
                    data.prior.push(Prior {
                        app: name,
                        source: "registry",
                        path: format!("{tag}\\{path}"),
                    })
                }
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn require_previously_observed_source_and_no_other_owner() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let app = "FixturePlayer";
        let p = base.join(app);
        std::fs::create_dir(&p).unwrap();
        let mut e = Evidence::default();
        e.previous.insert(fingerprint(app));
        let mut result = Found::default();
        shared(&mut result, &e, &base);
        assert!(result.prior.is_empty());
        e.previous.insert(mark("shared", &p.to_string_lossy()));
        shared(&mut result, &e, &base);
        assert_eq!(result.prior.len(), 1);
        let path = format!("Software\\{app}");
        e.previous.insert(mark("HKCU", &path));
        assert!(eligible(&e, "HKCU", app, &path));
        assert!(!eligible(&e, "HKLM", app, &path));
        e.active.insert(super::super::key(app));
        assert!(!eligible(&e, "HKCU", app, &path));
        shared(&mut result, &e, &base);
        assert_eq!(result.prior.len(), 1);
    }
}
