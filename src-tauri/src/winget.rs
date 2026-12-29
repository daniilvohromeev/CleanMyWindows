// Treat WinGet console text as untrusted display information. Only a fresh,
// exact, uniquely resolved upgrade from the same source may be installed.
use crate::protection::Rules;
use serde::Serialize;

const MISSING: &str = "WinGet недоступен. Проверьте установку App Installer.";
const FAILED: &str =
    "WinGet не смог проверить источник. Доступ ограничен или требуется согласие с условиями издателя.";
const UNREADABLE: &str = "Формат ответа WinGet не распознан. Установка недоступна.";
const CHANGED: &str = "Обновление изменилось. Повторите поиск.";
const INSTALL: &str =
    "Не удалось обновить программу в фоновом режиме. Проверьте доступность версии.";

#[derive(Clone, Serialize, Debug, PartialEq, Eq)]
pub struct Package {
    pub id: String,
    pub name: String,
    pub installed: String,
    pub available: String,
    pub source: String,
}
#[derive(serde::Deserialize)]
pub struct Ignore {
    pub id: String,
    pub version: Option<String>,
}
#[derive(Clone, Serialize, Debug)]
pub struct Manual {
    pub label: String,
    pub reason: &'static str,
}
#[derive(Clone, Default, Serialize, Debug)]
pub struct List {
    pub manual: Vec<Manual>,
    pub packages: Vec<Package>,
    pub skipped: usize,
    pub token: String,
}
fn safe(s: &str) -> bool {
    s.len() <= 150
        && s.as_bytes()
            .first()
            .is_some_and(|b| b.is_ascii_alphanumeric())
        && s.bytes()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'.' | b'+' | b'-' | b'_'))
        && !s.contains("...")
}
fn version(s: &str) -> bool {
    safe(s) && s.as_bytes().iter().any(|b| b.is_ascii_digit())
}
fn header(s: &str) -> bool {
    let line = s.trim();
    line.len() > 10 && line.chars().all(|c| c == '-')
}
fn output_lines(input: &str) -> Vec<String> {
    // Progress is rewritten with carriage returns. Do not interpret terminal codes.
    input
        .lines()
        .map(|line| line.rsplit('\r').next().unwrap_or("").trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
enum Source {
    Community,
    Store,
}
impl Source {
    fn name(self) -> &'static str {
        match self {
            Self::Community => "winget",
            Self::Store => "msstore",
        }
    }
    fn valid(self, id: &str) -> bool {
        safe(id)
            && match self {
                Self::Community => id.contains('.'),
                Self::Store => {
                    id.len() == 12
                        && id
                            .bytes()
                            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
                }
            }
    }
}
#[cfg(test)]
fn row(s: &str, upgrade: bool) -> Option<Package> {
    source_row(s, upgrade, Source::Community)
}
fn source_row(s: &str, upgrade: bool, source: Source) -> Option<Package> {
    if s.contains(['\x1b', '\u{fffd}']) {
        return None;
    }
    let mut tokens = s.split_whitespace().collect::<Vec<_>>();
    if tokens.last() == Some(&source.name()) {
        tokens.pop();
    }
    let available = if upgrade { tokens.pop()? } else { "" };
    let installed = tokens.pop()?;
    let id = tokens.pop()?;
    if tokens.is_empty()
        || !source.valid(id)
        || !version(installed)
        || upgrade && (!version(available) || available == installed)
    {
        return None;
    }
    let name = tokens.join(" ");
    if name.chars().any(|c| c.is_control()) || name.len() > 260 {
        return None;
    }
    Some(Package {
        id: id.into(),
        name,
        installed: installed.into(),
        available: available.into(),
        source: source.name().into(),
    })
}
#[cfg(test)]
fn parse(input: &str, upgrade: bool) -> Result<List, String> {
    parse_source(input, upgrade, Source::Community)
}
fn parse_source(input: &str, upgrade: bool, source: Source) -> Result<List, String> {
    let lines = output_lines(input);
    let at = lines
        .iter()
        .position(|line| header(line))
        .ok_or(UNREADABLE)?;
    let mut result = List {
        token: crate::now().to_string(),
        ..Default::default()
    };
    let mut duplicate = std::collections::HashSet::new();
    let mut keys = std::collections::HashSet::new();
    for line in &lines[at + 1..] {
        if header(line) {
            break;
        }
        if let Some(item) = source_row(line, upgrade, source) {
            let id = item.id.to_ascii_lowercase();
            if !keys.insert(id.clone()) {
                duplicate.insert(id);
            }
            result.packages.push(item)
        } else if line.contains('.') || line.contains('…') || line.ends_with(" msstore") {
            if result.manual.len() < 300 && !line.chars().any(|c| c.is_control()) {
                let reason = if line.contains('…') || line.contains("...") {
                    "truncated"
                } else if line.to_ascii_lowercase().contains("unknown")
                    || line.to_lowercase().contains("неизвест")
                {
                    "unknown"
                } else if line.contains("msstore") {
                    "source"
                } else {
                    "format"
                };
                result.manual.push(Manual {
                    label: line.chars().take(250).collect(),
                    reason,
                });
            }
            result.skipped += 1
        }
        if result.packages.len() > 5000 {
            return Err(UNREADABLE.into());
        }
    }
    result.packages.retain(|p| {
        if duplicate.contains(&p.id.to_ascii_lowercase()) {
            result.skipped += 1;
            false
        } else {
            true
        }
    });
    if result.packages.is_empty() && result.skipped > 0 && result.manual.is_empty() {
        return Err(UNREADABLE.into());
    }
    Ok(result)
}
fn query_args(id: Option<&str>, upgrade: bool, source: Source) -> Vec<&str> {
    let mut args = vec!["list", "--source", source.name(), "--disable-interactivity"];
    if source == Source::Store {
        args.extend(["--authentication-mode", "silent"])
    }
    if upgrade {
        args.push("--upgrade-available")
    }
    if let Some(id) = id {
        args.extend(["--id", id, "--exact"])
    }
    args
}
fn install_args(p: &Package, source: Source) -> Vec<&str> {
    let mut args = vec![
        "upgrade",
        "--source",
        source.name(),
        "--id",
        &p.id,
        "--exact",
        "--version",
        &p.available,
        "--silent",
        "--disable-interactivity",
    ];
    if source == Source::Store {
        args.extend(["--authentication-mode", "silent"])
    }
    args
}

#[cfg(windows)]
fn invoke(args: &[&str], installing: bool) -> Result<(u32, String), String> {
    use std::{
        io::Read,
        os::windows::process::CommandExt,
        process::{Command, Stdio},
        time::{Duration, Instant},
    };
    let exe = dirs::data_local_dir()
        .ok_or(MISSING)?
        .join("Microsoft/WindowsApps/winget.exe");
    let mut child = Command::new(exe)
        .args(args)
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| MISSING)?;
    let mut stdout = child.stdout.take().ok_or(FAILED)?;
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let mut block = [0; 8192];
        while let Ok(n) = stdout.read(&mut block) {
            if n == 0 {
                break;
            }
            if bytes.len() < 4 * 1024 * 1024 {
                bytes.extend_from_slice(&block[..n])
            }
        }
        bytes
    });
    let started = Instant::now();
    loop {
        if let Some(status) = child.try_wait().map_err(|_| FAILED)? {
            let bytes = reader.join().map_err(|_| FAILED)?;
            if bytes.len() >= 4 * 1024 * 1024 {
                return Err(UNREADABLE.into());
            }
            return Ok((
                status.code().unwrap_or(-1) as u32,
                String::from_utf8_lossy(&bytes).into_owned(),
            ));
        }
        if !installing && started.elapsed() > Duration::from_secs(60) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(FAILED.into());
        }
        std::thread::sleep(Duration::from_millis(100))
    }
}
#[cfg(not(windows))]
fn invoke(_args: &[&str], _installing: bool) -> Result<(u32, String), String> {
    Err(MISSING.into())
}

fn query(id: Option<&str>, upgrade: bool, source: Source) -> Result<List, String> {
    let (code, output) = invoke(&query_args(id, upgrade, source), false)?;
    if matches!(code, 0x8A150014 | 0x8A15002B) && upgrade {
        return Ok(List {
            token: crate::now().to_string(),
            ..Default::default()
        });
    }
    if code != 0 {
        return Err(FAILED.into());
    }
    parse_source(&output, upgrade, source)
}
fn protected(rules: &Rules, item: &Package) -> bool {
    rules.list().iter().any(|r| {
        r.product.as_ref().is_some_and(|id| {
            (id.eq_ignore_ascii_case(&item.id)
                && r.version.as_ref().is_none_or(|v| v == &item.available))
                || (r.scope.is_empty()
                    && r.label.trim().to_lowercase() == item.name.trim().to_lowercase())
        })
    })
}
pub fn check(rules: &Rules) -> Result<List, String> {
    check_source(rules, Source::Community)
}
pub fn store_updates(rules: &Rules) -> Result<List, String> {
    check_source(rules, Source::Store)
}
fn check_source(rules: &Rules, source: Source) -> Result<List, String> {
    let mut found = query(None, true, source)?;
    found.packages.retain(|item| {
        if protected(rules, item) || item.id.to_lowercase().contains("cleanmywindows") {
            found.skipped += 1;
            false
        } else {
            true
        }
    });
    Ok(found)
}
#[derive(Default, Serialize)]
pub struct Description {
    publisher: String,
    summary: String,
    release: String,
    url: String,
    bytes: Option<u64>,
}
fn describe(input: &str) -> Description {
    let mut result = Description::default();
    for line in output_lines(input) {
        if line.chars().any(|c| c.is_control()) {
            continue;
        }
        let Some((field, text)) = line.split_once(':') else {
            continue;
        };
        let text = text.trim();
        match field.to_lowercase().trim() {
            "publisher" | "издатель" => result.publisher = text.chars().take(160).collect(),
            "description" | "описание" => result.summary = text.chars().take(900).collect(),
            "release notes" | "заметки о выпуске" | "примечания к выпуску" => {
                result.release = text.chars().take(1500).collect()
            }
            "release notes url"
            | "url-адрес заметок о выпуске"
            | "url-адрес примечаний к выпуску" => {
                if let Ok(url) = tauri::Url::parse(text) {
                    if url.scheme() == "https"
                        && url.username().is_empty()
                        && url.password().is_none()
                        && url.host_str().is_some()
                        && text.len() < 1024
                    {
                        result.url = url.into();
                    }
                }
            }
            "installer size" | "размер установщика" => {
                result.bytes = text.strip_suffix(" bytes").unwrap_or(text).parse().ok()
            }
            _ => {}
        }
    }
    result
}
impl List {
    pub fn describe(&self, token: &str, id: &str) -> Result<Description, String> {
        let p = self.approved(token, id)?;
        let (status, result) = invoke(
            &[
                "show",
                "--id",
                &p.id,
                "--exact",
                "--version",
                &p.available,
                "--source",
                "winget",
                "--disable-interactivity",
            ],
            false,
        )?;
        if status != 0 {
            return Err(FAILED.into());
        }
        Ok(describe(&result))
    }
    fn approved(&self, token: &str, id: &str) -> Result<&Package, String> {
        self.approved_source(token, id, Source::Community)
    }
    fn approved_source(&self, token: &str, id: &str, source: Source) -> Result<&Package, String> {
        if token.is_empty() || token != self.token {
            return Err(CHANGED.into());
        }
        self.packages
            .iter()
            .find(|p| {
                p.id == id && source.valid(id) && p.source == source.name() && version(&p.available)
            })
            .ok_or_else(|| CHANGED.into())
    }
    pub fn install(&self, token: &str, id: &str, rules: &Rules) -> Result<String, String> {
        self.apply(token, id, rules, Source::Community)
    }
    pub fn install_store(&self, token: &str, id: &str, rules: &Rules) -> Result<String, String> {
        self.apply(token, id, rules, Source::Store)
    }
    fn apply(
        &self,
        token: &str,
        id: &str,
        rules: &Rules,
        source: Source,
    ) -> Result<String, String> {
        let p = self.approved_source(token, id, source)?;
        if protected(rules, p) {
            return Err(crate::protection::LOCKED.into());
        }
        let current = query(Some(id), true, source)?;
        if current.packages.len() != 1
            || current.packages[0].id != p.id
            || current.packages[0].installed != p.installed
            || current.packages[0].available != p.available
        {
            return Err(CHANGED.into());
        }
        let (code, _) = invoke(&install_args(p, source), true)?;
        if code != 0 {
            return Err(INSTALL.into());
        }
        let confirmed = query(Some(id), false, source).is_ok_and(|list| {
            list.packages.len() == 1
                && list.packages[0].id == p.id
                && list.packages[0].installed == p.available
        });
        Ok(if confirmed { "updated" } else { "verify" }.into())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn multilingual_list_and_precise_upgrade() {
        let text="Progress\rИмя                   ИД                 Версия   Доступно   Источник\n----------------------------------------------------------------\nExample Editor   Example.Editor   1.0.0   1.2.0    winget\nOther App         Other.App        2.2   3.0\n";
        let r = parse(text, true).unwrap();
        assert_eq!(r.packages.len(), 2);
        let p = r.approved(&r.token, "Example.Editor").unwrap();
        assert_eq!(p.name, "Example Editor");
        let args = install_args(p, Source::Community);
        for arg in [
            "--exact",
            "--silent",
            "--disable-interactivity",
            "--source",
            "winget",
            "--id",
            "Example.Editor",
            "--version",
            "1.2.0",
        ] {
            assert!(args.contains(&arg))
        }
        for arg in [
            "--all",
            "--force",
            "--interactive",
            "--accept-source-agreements",
            "--accept-package-agreements",
        ] {
            assert!(!args.contains(&arg))
        }
        assert!(r.approved("stale", "Other.App").is_err());
        assert!(r.approved(&r.token, "NotIn.List").is_err());
    }
    #[test]
    fn store_is_separate_exact_and_never_opens_sign_in() {
        let list=parse_source("Title\n-------------------\nPhoto Viewer 9AAABBB777CC 1.0 1.2 msstore\nOther Ex.Editor 2.0 3.0 winget\nInvalid 9FOO 1.0 1.2 msstore",true,Source::Store).unwrap();
        assert_eq!(list.packages.len(), 1);
        let id = "9AAABBB777CC";
        let p = list
            .approved_source(&list.token, id, Source::Store)
            .unwrap();
        assert!(list.approved(&list.token, id).is_err());
        assert!(list.approved_source("old", id, Source::Store).is_err());
        let args = install_args(p, Source::Store);
        for values in [&args, &query_args(Some(id), true, Source::Store)] {
            assert!(values.windows(2).any(|p| p == ["--source", "msstore"]));
            assert!(values
                .windows(2)
                .any(|p| p == ["--authentication-mode", "silent"]));
            assert!(values.contains(&"--exact") && values.contains(&"--disable-interactivity"));
            assert!(!values.contains(&"--accept-source-agreements"));
        }
        assert!(args.contains(&"--silent"));
        assert!(!args.contains(&"--force"));
    }
    #[test]
    fn unverified_packages_are_read_only_and_metadata_has_no_commands() {
        let list=parse("Name\n-----------------\nExample Ex.Editor Unknown 2.0 winget\nOther Ex.Unknown 3.2 4.5 msstore",true).unwrap();
        assert_eq!(list.manual.len(), 2);
        assert!(list.packages.is_empty());
        assert!(list.approved(&list.token, "Ex.Editor").is_err());
        let d=describe("Publisher: Example\nRelease Notes URL: file:///tmp/example\nInstaller URL: https://bad.test\nInstaller size: 12 bytes");
        assert_eq!(d.publisher, "Example");
        assert!(d.url.is_empty());
        assert_eq!(d.bytes, Some(12));
        assert_eq!(
            describe("Release Notes URL: https://example.com/v2").url,
            "https://example.com/v2"
        );
    }
    #[test]
    fn exact_package_ignore_is_scoped_to_one_version() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().canonicalize().unwrap().join("app-conf.json");
        let mut r = crate::protection::Rule::app("Test.App", "Test", vec![], true)
            .scoped("updates")
            .unwrap();
        r.version = Some("2.0".into());
        let mut policy = Rules::default();
        policy.add(&path, r).unwrap();
        let a = row("Test Test.App 1.0 2.0 winget", true).unwrap();
        assert!(protected(&policy, &a));
        assert!(!protected(
            &policy,
            &Package {
                available: "3.0".into(),
                ..a.clone()
            }
        ));
        assert!(!protected(
            &policy,
            &Package {
                id: "Test.AppTools".into(),
                ..a
            }
        ));
        assert!(!policy.for_scope("apps").product("Test.App", "Test"));
    }
    #[test]
    fn ambiguous_truncated_or_unknown_is_not_actionable() {
        for value in [
            "Example  App.Foo… 1.2 1.3",
            "Example  App.Foo Unknown 1.3",
            "Example App.Foo 1.2 1.3 wrong",
            "Other --flag 1.2 3.4",
            "App A.Name 1.2 1.2",
        ] {
            assert!(row(value, true).is_none());
        }
        assert!(parse("Bad input", true).is_err());
        assert!(parse(
            "header\n-------------------\nV A.Id 1.0 2.0\nV A.Id 1.1 2.0",
            true
        )
        .is_err());
    }
}
