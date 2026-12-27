// Reviewed, versioned cleanup rules. Ownership comes from a known parent,
// never from a global filename or extension search.
use crate::{personal, valid, Root};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
const APPS: &[(&str, &str, &str)] = &[
    ("code", "Code", "Code.exe"),
    ("cursor", "Cursor", "Cursor.exe"),
    ("vscodeInsiders", "Code - Insiders", "Code - Insiders.exe"),
    ("windsurf", "Windsurf", "Windsurf.exe"),
    ("claude", "Claude", "Claude.exe"),
    ("discord", "discord", "Discord.exe"),
    ("slack", "Slack", "slack.exe"),
    ("notion", "Notion", "Notion.exe"),
    ("postman", "Postman", "Postman.exe"),
    ("figma", "Figma", "Figma.exe"),
];
const BROWSERS: &[(&str, &str, &str)] = &[
    ("chrome", "Google/Chrome/User Data", "chrome.exe"),
    ("edge", "Microsoft/Edge/User Data", "msedge.exe"),
    (
        "brave",
        "BraveSoftware/Brave-Browser/User Data",
        "brave.exe",
    ),
    ("vivaldi", "Vivaldi/User Data", "vivaldi.exe"),
];
fn subdirs(parent: &Path) -> Vec<PathBuf> {
    if !valid(parent) {
        return Vec::new();
    }
    fs::read_dir(parent)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let p = entry.path();
            (entry.file_type().is_ok_and(|t| t.is_dir()) && valid(&p)).then_some(p)
        })
        .collect()
}
fn add(root: &mut Vec<Root>, kind: &str, path: PathBuf) {
    if path.exists() {
        root.push(Root(kind.into(), path))
    }
}
fn profiles(root: &mut Vec<Root>, local: &Path) {
    for (kind, rel, _) in BROWSERS {
        for profile in subdirs(&local.join(rel)) {
            let name = profile.file_name().unwrap_or_default().to_string_lossy();
            if name != "Default"
                && !name.strip_prefix("Profile ").is_some_and(|suffix| {
                    !suffix.is_empty() && suffix.bytes().all(|c| c.is_ascii_digit())
                })
            {
                continue;
            }
            for cache in ["Cache", "Code Cache", "GPUCache"] {
                add(root, kind, profile.join(cache))
            }
        }
    }
    for p in subdirs(&local.join("Mozilla/Firefox/Profiles")) {
        add(root, "firefox", p.join("cache2"))
    }
    for path in ["Opera Stable", "Opera GX Stable"] {
        add(
            root,
            "opera",
            local.join("Opera Software").join(path).join("Cache"),
        )
    }
}
pub fn roots() -> Vec<Root> {
    let mut list = vec![];
    if let Some(local) = dirs::data_local_dir() {
        for (k, p) in [
            ("temp", "Temp"),
            ("logs", "CrashDumps"),
            ("graphics", "D3DSCache"),
        ] {
            list.push(Root(k.into(), local.join(p)));
        }
        for (k, p) in [
            ("graphics", "NVIDIA/DXCache"),
            ("graphics", "NVIDIA/GLCache"),
            ("graphics", "AMD/DxCache"),
            ("reports", "Microsoft/Windows/WER/ReportArchive"),
        ] {
            add(&mut list, k, local.join(p))
        }
        profiles(&mut list, &local);
    }
    if let Some(roaming) = dirs::data_dir() {
        for (kind, folder, _) in APPS {
            for sub in ["Cache", "Code Cache", "GPUCache", "DawnCache", "CachedData"] {
                add(&mut list, kind, roaming.join(folder).join(sub));
            }
        }
    }
    list
}
pub fn browser(kind: &str) -> bool {
    BROWSERS.iter().any(|(k, _, _)| *k == kind) || matches!(kind, "firefox" | "opera")
}
pub fn owner(kind: &str) -> Option<&'static str> {
    match kind {
        "firefox" => Some("firefox.exe"),
        "opera" => Some("opera.exe"),
        _ => APPS
            .iter()
            .chain(BROWSERS)
            .find(|(k, _, _)| *k == kind)
            .map(|(_, _, exe)| *exe),
    }
}
pub fn profile(kind: &str, root: &Path) -> Option<String> {
    if !browser(kind) {
        return None;
    }
    root.parent()?.file_name()?.to_str().map(String::from)
}
pub fn running() -> Option<HashSet<String>> {
    crate::tasks::snapshot()
        .ok()
        .map(|(_, list)| list.into_iter().map(|t| t.name.to_lowercase()).collect())
}
pub fn locked(kind: &str, apps: &Option<HashSet<String>>) -> bool {
    owner(kind).is_some_and(|exe| {
        apps.as_ref()
            .is_none_or(|a| a.contains(&exe.to_lowercase()))
    })
}

pub fn allowed(kind: &str, path: &Path) -> bool {
    if personal(kind) {
        return true;
    }
    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    let name = name.to_lowercase();
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if [
        "login data",
        "cookies",
        "history",
        "preferences",
        "bookmarks",
        "web data",
        "local state",
        "keyring",
        "credentials",
        "session storage",
        "license",
        "licence",
        "tokens",
        "wallet",
    ]
    .iter()
    .any(|s| name.contains(s))
    {
        return false;
    }
    if matches!(kind, "logs" | "reports") {
        return matches!(ext.as_str(), "dmp" | "mdmp" | "wer" | "etl" | "log");
    }
    if kind == "temp" {
        return matches!(
            ext.as_str(),
            "tmp"
                | "temp"
                | "bak.tmp"
                | "log"
                | "cache"
                | "etl"
                | "old"
                | "dmp"
                | "mdmp"
                | "part"
                | ""
        ) && name != "desktop.ini"
            && !name.starts_with('.');
    }
    if kind == "graphics" {
        return matches!(
            ext.as_str(),
            "bin" | "cache" | "toc" | "tmp" | "dxil" | "idx" | ""
        );
    }
    if owner(kind).is_none() {
        return false;
    }
    matches!(
        ext.as_str(),
        "tmp" | "cache" | "bin" | "index" | "blob" | "log" | "old" | ""
    ) && !name.starts_with('.')
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_profile_caches_are_scanned() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        for p in [
            "Default/Cache",
            "Profile 1/Code Cache",
            "Profile 2/GPUCache",
            "Profile 1/Network",
            "User/Cache",
            "Guest Profile/Cache",
        ] {
            fs::create_dir_all(base.join("Google/Chrome/User Data").join(p)).unwrap();
        }
        let mut roots = vec![];
        profiles(&mut roots, &base);
        assert_eq!(roots.len(), 3);
        assert!(roots
            .iter()
            .any(|Root(k, p)| profile(k, p).as_deref() == Some("Profile 1")));
        assert!(roots.iter().all(|Root(k, _)| browser(k)));
    }
    #[test]
    fn deny_profile_data_and_active_apps() {
        for private in [
            "Cookies",
            "Login Data",
            "History",
            "cloud.db",
            "token.json",
            "chat.sqlite",
            "license.bin",
            "saved.sav",
            "secrets.key",
            "report.xlsx",
            "model.gguf",
            "backup.zip",
            "app.exe",
        ] {
            for kind in ["temp", "edge", "code", "graphics", "claude"] {
                assert!(!allowed(kind, Path::new(private)), "{kind} {private}")
            }
        }
        assert!(allowed("chrome", Path::new("f_000005")));
        assert!(allowed("graphics", Path::new("shader.bin")));
        assert!(locked(
            "code",
            &Some(HashSet::from(["code.exe".to_string()]))
        ));
        assert!(locked("edge", &None));
        assert!(!locked("chrome", &Some(HashSet::new())));
    }
}
