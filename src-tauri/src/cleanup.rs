// Reviewed, versioned cleanup rules. Ownership comes from a known parent,
// never from a global filename or extension search.
use crate::{personal, valid, Root};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
#[derive(serde::Deserialize)]
struct Catalog {
    version: String,
    rules: Vec<Layout>,
}
#[derive(serde::Deserialize)]
struct Layout {
    kind: String,
    folder: String,
    process: String,
    layout: String,
    base: String,
    children: Vec<String>,
    protected: Vec<String>,
    schema: u16,
}
fn catalog() -> &'static Catalog {
    static DATA: std::sync::OnceLock<Catalog> = std::sync::OnceLock::new();
    DATA.get_or_init(|| {
        serde_json::from_str(include_str!("../../src/rules.json")).expect("embedded rule catalog")
    })
}
pub fn version() -> &'static str {
    &catalog().version
}

pub fn kinds() -> std::collections::BTreeSet<&'static str> {
    catalog().rules.iter().map(|r| r.kind.as_str()).collect()
}

/// Continuation uses the native snapshot limit, never the number of rows
/// that remain visible after exclusions, filters or a partial cleanup.
#[derive(Default)]
pub struct Continuation {
    scope: String,
    source: Option<String>,
    last: usize,
}
impl Continuation {
    pub fn remember(&mut self, scope: &str, report: &crate::Report) {
        self.scope = scope.to_owned();
        self.source = report
            .source
            .as_ref()
            .map(|s| s.id.clone())
            .or_else(|| report.sync.as_ref().map(|a| a.id.clone()));
        self.last = if report.limited { report.limit } else { 0 };
    }
    pub fn next(
        &self,
        scope: &str,
        target: Option<&str>,
        previous: Option<usize>,
    ) -> Result<usize, String> {
        if previous.is_none() {
            return Ok(crate::BATCH);
        }
        if self.scope != scope
            || target != self.source.as_deref()
            || self.last < crate::BATCH
            || previous != Some(self.last)
        {
            return Err("Проверка уже изменилась. Обновите результаты.".into());
        }
        Ok(crate::batch_limit(previous, self.last))
    }
}

/// A single, shared definition of a scan for the desktop and terminal.
pub struct Request<'a> {
    pub scope: &'a str,
    pub quick: bool,
    pub days: u32,
    pub blocked: HashSet<String>,
    pub chosen: Option<crate::volumes::Source>,
    pub limit: usize,
}
impl Request<'_> {
    pub fn run(
        self,
        stop: &std::sync::atomic::AtomicBool,
        rules: &crate::Rules,
        mut event: impl FnMut(usize, &str),
    ) -> Result<(Vec<Root>, crate::Report), String> {
        self.run_reporting(stop, rules, |count, kind, _, _| event(count, kind))
    }

    pub fn run_reporting(
        self,
        stop: &std::sync::atomic::AtomicBool,
        rules: &crate::Rules,
        mut event: impl FnMut(usize, &str, usize, usize),
    ) -> Result<(Vec<Root>, crate::Report), String> {
        let Self {
            scope,
            quick,
            days,
            blocked,
            chosen,
            limit,
        } = self;
        if !matches!(scope, "smart" | "clean" | "privacy" | "files")
            || (chosen.is_some() && scope != "files")
        {
            return Err("Для карты нужен полный анализ тома".into());
        }
        let sources = if let Some(source) = &chosen {
            Sources {
                roots: vec![Root("location".into(), source.root.clone())],
                ..Default::default()
            }
        } else {
            sources(scope, quick, &blocked, rules)
        };
        let extras = scope == "smart" && !blocked.contains("clean");
        let check_bins = extras && !blocked.contains("bins");
        let check_mail = extras && !blocked.contains("mail");
        let total_extra = usize::from(check_bins) + usize::from(check_mail);
        let mut report = crate::scan_observed(
            &sources.roots,
            days,
            stop,
            rules,
            limit,
            |n, kind, i, total| event(n, kind, i, total + total_extra),
        )?;
        let completed =
            sources.roots.len() + usize::from(sources.roots.iter().any(|r| crate::personal(&r.0)));
        let total = completed + total_extra;
        if check_bins {
            event(report.checked, "bins", completed, total);
            let bins = crate::resources::bins();
            if !bins.is_empty() {
                report.recycle = Some(bins.iter().map(|b| b.bytes.max(0) as u64).sum());
            }
        }
        if check_mail {
            event(
                report.checked,
                "mail",
                completed + usize::from(check_bins),
                total,
            );
            let mail = crate::library::Inventory::scan("mail", &rules.for_scope("mail"), stop)?;
            report.partial_mail = mail.skipped != 0 || mail.limited || !mail.unavailable.is_empty();
            report.attachments = Some(mail.rows.iter().map(|r| r.bytes).sum());
        }
        report.disabled = blocked.into_iter().collect();
        report.quick = quick;
        report.skipped += sources.omitted.iter().map(|c| c.skipped).sum::<usize>();
        report.coverage.extend(sources.omitted);
        report.source = chosen.map(|s| s.refresh()).transpose()?;

        Ok((sources.roots, report))
    }
}

#[derive(Default)]
pub struct Sources {
    pub roots: Vec<Root>,
    pub omitted: Vec<crate::Coverage>,
}
impl Sources {
    fn record(&mut self, kind: &str, path: PathBuf, status: &'static str) {
        self.omitted.push(crate::Coverage {
            kind: kind.into(),
            path,
            status,
            skipped: usize::from(status == "denied"),
            excluded: usize::from(status == "excluded"),
            ..Default::default()
        });
    }
    fn profiles(&mut self, rule: &Layout, parent: &Path, rules: &crate::Rules) {
        let kind = &rule.kind;
        if rules.covers(parent) {
            self.record(kind, parent.into(), "excluded");
            return;
        }
        if !valid(parent) {
            self.record(
                kind,
                parent.into(),
                if matches!(parent.try_exists(), Ok(false)) {
                    "absent"
                } else {
                    "denied"
                },
            );
            return;
        }
        let Ok(entries) = fs::read_dir(parent) else {
            self.record(kind, parent.into(), "denied");
            return;
        };
        let before = self.roots.len();
        let omitted = self.omitted.len();
        for entry in entries {
            let Ok(entry) = entry else {
                self.record(kind, parent.into(), "denied");
                continue;
            };
            let path = entry.path();
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if !profile_name(&rule.layout, name) {
                continue;
            }
            if rules.covers(&path) {
                self.record(kind, path, "excluded");
                continue;
            }
            if !valid(&path) || !path.is_dir() {
                self.record(kind, path, "denied");
                continue;
            }
            self.add(rule, &path)
        }
        if before == self.roots.len() && omitted == self.omitted.len() {
            self.record(kind, parent.into(), "unrecognized")
        }
    }
    fn add(&mut self, rule: &Layout, parent: &Path) {
        if rule.layout == "windows" {
            self.roots.push(Root(rule.kind.clone(), parent.to_owned()));
            return;
        }
        for cache in &rule.children {
            self.roots.push(Root(rule.kind.clone(), parent.join(cache)))
        }
    }
}
fn profile_name(layout: &str, name: &str) -> bool {
    match layout {
        "chromium" => {
            name == "Default"
                || name.strip_prefix("Profile ").is_some_and(|suffix| {
                    !suffix.is_empty() && suffix.bytes().all(|c| c.is_ascii_digit())
                })
        }
        "mozilla" => name.split_once('.').is_some_and(|(id, label)| {
            id.len() == 8 && id.bytes().all(|c| c.is_ascii_alphanumeric()) && !label.is_empty()
        }),
        _ => false,
    }
}
pub fn sources(
    scope: &str,
    quick: bool,
    disabled: &HashSet<String>,
    rules: &crate::Rules,
) -> Sources {
    let mut list = Sources::default();
    let local = dirs::data_local_dir();
    let roaming = dirs::data_dir();
    let browser_rules = rules.for_scope("privacy");
    let mut disabled_kinds = HashSet::new();
    for rule in &catalog().rules {
        let k = &rule.kind;
        let module = crate::protection::module(k);
        if scope != "smart" && scope != module {
            continue;
        }
        if disabled.contains(module) || disabled.contains(k) {
            if disabled_kinds.insert(k) {
                list.record(k, PathBuf::new(), "disabled")
            }
            continue;
        }
        let dir = if rule.base == "local" {
            &local
        } else {
            &roaming
        };
        let Some(dir) = dir else {
            list.record(k, PathBuf::new(), "unavailable");
            continue;
        };
        let parent = dir.join(&rule.folder);
        match (rule.schema, rule.layout.as_str()) {
            (1, "chromium" | "mozilla") => list.profiles(rule, &parent, &browser_rules),
            (1, "opera" | "electron" | "windows" | "logs") => list.add(rule, &parent),
            _ => list.record(k, parent, "unrecognized"),
        }
    }
    if matches!(scope, "smart" | "files") {
        type Folder = (&'static str, fn() -> Option<PathBuf>);
        let personal: [Folder; 6] = [
            ("downloads", dirs::download_dir),
            ("desktop", dirs::desktop_dir),
            ("documents", dirs::document_dir),
            ("pictures", dirs::picture_dir),
            ("videos", dirs::video_dir),
            ("music", dirs::audio_dir),
        ];
        for (k, get) in personal {
            if disabled.contains("files") || disabled.contains(k) {
                list.record(k, PathBuf::new(), "disabled")
            } else if quick && k != "downloads" {
                list.record(k, PathBuf::new(), "deferred")
            } else if let Some(path) = get() {
                list.roots.push(Root(k.into(), path))
            } else {
                list.record(k, PathBuf::new(), "unavailable")
            }
        }
    }
    list
}
pub fn roots() -> Vec<Root> {
    sources("smart", false, &HashSet::new(), &crate::Rules::default())
        .roots
        .into_iter()
        .filter(|r| !personal(&r.0))
        .collect()
}
pub fn browser(kind: &str) -> bool {
    catalog()
        .rules
        .iter()
        .any(|r| r.kind == kind && matches!(r.layout.as_str(), "chromium" | "opera" | "mozilla"))
}
pub fn owner(kind: &str) -> Option<&'static str> {
    catalog()
        .rules
        .iter()
        .find(|r| r.kind == kind && !r.process.is_empty())
        .map(|r| r.process.as_str())
}
pub fn outside_private_data(kind: &str, base: &Path, path: &Path) -> bool {
    let Ok(relative) = path.strip_prefix(base) else {
        return false;
    };
    if personal(kind) {
        return true;
    }
    let Some(layout) = catalog().rules.iter().find(|r| r.kind == kind) else {
        return false;
    };
    !relative.components().any(|c| {
        c.as_os_str().to_str().is_none_or(|s| {
            layout.protected.iter().any(|p| {
                if p.starts_with('.') {
                    s.to_ascii_lowercase().ends_with(p)
                } else {
                    s.eq_ignore_ascii_case(p)
                }
            })
        })
    })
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
    if kind.starts_with("rotation_") {
        if owner(kind).is_none() {
            return false;
        }
        if let Some((prefix, seq)) = name.rsplit_once(".log.") {
            return !prefix.is_empty() && (seq == "old" || seq.parse::<u16>().is_ok_and(|v| v > 0));
        }
        if let Some(stem) = name.strip_suffix(".log") {
            let tail = stem
                .rsplit_once('_')
                .or_else(|| stem.rsplit_once('-'))
                .map_or("", |(_, date)| date);
            return tail.len() == 8
                && tail.bytes().all(|c| c.is_ascii_digit())
                && tail.starts_with("20");
        }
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
        let mut s = Sources::default();
        let r = catalog().rules.iter().find(|r| r.kind == "chrome").unwrap();
        s.profiles(r, &base.join(&r.folder), &crate::Rules::default());
        let roots: Vec<_> = s.roots.into_iter().filter(|r| r.1.exists()).collect();
        assert_eq!(roots.len(), 3);
        assert!(roots
            .iter()
            .any(|Root(k, p)| profile(k, p).as_deref() == Some("Profile 1")));
        assert!(roots.iter().all(|Root(k, _)| browser(k)));
    }
    #[test]
    fn continuation_respects_the_source_and_native_limit_after_cleanup() {
        let mut cursor = Continuation::default();
        let report = crate::Report {
            limited: true,
            limit: crate::BATCH,
            ..Default::default()
        };
        cursor.remember("smart", &report);
        assert!(report.files.is_empty());
        assert_eq!(cursor.next("smart", None, Some(100000)).unwrap(), 200000);
        assert!(cursor.next("smart", None, Some(200000)).is_err());
        assert!(cursor
            .next("smart", Some("new-source"), Some(100000))
            .is_err());
        assert!(cursor.next("files", None, Some(100000)).is_err());
        cursor.remember("smart", &crate::Report::default());
        assert!(cursor.next("smart", None, Some(100000)).is_err());
        assert_eq!(cursor.next("files", None, None).unwrap(), 100000);
    }
    #[test]
    fn disabled_sources_are_not_opened() {
        let s = sources(
            "smart",
            false,
            &HashSet::from(["privacy".into(), "clean".into(), "files".into()]),
            &crate::Rules::default(),
        );
        assert!(s.roots.is_empty());
        assert!(s
            .omitted
            .iter()
            .all(|r| r.status == "disabled" && r.path.as_os_str().is_empty()));
    }
    #[test]
    fn each_layout_rejects_profile_data_changed_files_and_running_owners() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        for rule in &catalog().rules {
            let k = &rule.kind;
            assert_eq!(rule.schema, 1);
            let dir = base
                .join(&rule.folder)
                .join(rule.children.first().map_or("", String::as_str));
            fs::create_dir_all(&dir).unwrap();
            let sample = dir.join(match k.as_str() {
                "logs" | "reports" => "test.dmp",
                k if k.starts_with("rotation_") => "main.log.1",
                _ => "sample.tmp",
            });
            assert!(
                allowed(k, &sample) && outside_private_data(k, &dir, &sample),
                "{k}"
            );
            for private in &rule.protected {
                let p = dir.join(private).join("test.tmp");
                assert!(!outside_private_data(k, &dir, &p), "{k} {private}");
            }
            assert!(!outside_private_data(k, &dir, &base.join("sibling.tmp")));
            if !rule.process.is_empty() {
                assert!(locked(
                    k,
                    &Some(HashSet::from([rule.process.to_lowercase()]))
                ));
                assert!(locked(k, &None));
                assert!(!locked(k, &Some(HashSet::new())));
            }
            fs::write(&sample, b"cache").unwrap();
            let item = crate::Item {
                created: None,
                accessed: None,
                known: None,
                origin: None,
                locked: false,
                profile: None,
                cloud: None,
                id: "1".into(),
                path: sample.clone(),
                kind: k.clone(),
                size: 5,
                modified: crate::stamp(&fs::metadata(&sample).unwrap()).unwrap(),
                group: None,
                hash: None,
                staged: None,
            };
            assert!(crate::matches_file(&item, &sample));
            fs::write(&sample, b"replacement").unwrap();
            assert!(!crate::matches_file(&item, &sample));
        }
    }
    #[test]
    fn rotated_logs_require_a_known_owner_and_separate_filename() {
        for kind in ["rotation_code", "rotation_claude", "rotation_lmstudio"] {
            for file in [
                "main.log",
                "current.log",
                "abc.trace",
                "logs.json",
                "Token.json",
                "main.log.0",
                "report.xls",
                "chat.db",
            ] {
                assert!(!allowed(kind, Path::new(file)));
            }
            for file in [
                "main.log.1",
                "renderer.log.2",
                "main.log.old",
                "window-20251002.log",
            ] {
                assert!(allowed(kind, Path::new(file)))
            }
        }
        assert!(!allowed("rotation_unknown", Path::new("test.log.1")));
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
