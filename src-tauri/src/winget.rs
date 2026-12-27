// Treat WinGet console text as untrusted display information. Only a fresh,
// exact, uniquely resolved upgrade from the same source may be installed.
use crate::protection::Rules;
use serde::Serialize;

const MISSING: &str = "WinGet недоступен. Проверьте установку App Installer.";
const FAILED: &str =
    "WinGet не смог проверить источник. Откройте WinGet для проверки настроек и условий источника.";
const UNREADABLE: &str = "Формат ответа WinGet не распознан. Установка недоступна.";
const CHANGED: &str = "Обновление изменилось. Повторите поиск.";
const INSTALL: &str =
    "Установщик не завершил обновление. Проверьте запросы Windows и повторите поиск.";

#[derive(Clone, Serialize, Debug, PartialEq, Eq)]
pub struct Package {
    pub id: String,
    pub name: String,
    pub installed: String,
    pub available: String,
    pub source: String,
}
#[derive(Clone, Default, Serialize, Debug)]
pub struct List {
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
fn row(s: &str, upgrade: bool) -> Option<Package> {
    if s.contains(['\x1b', '\u{fffd}']) {
        return None;
    }
    let mut tokens = s.split_whitespace().collect::<Vec<_>>();
    if tokens.last() == Some(&"winget") {
        tokens.pop();
    }
    let available = if upgrade { tokens.pop()? } else { "" };
    let installed = tokens.pop()?;
    let id = tokens.pop()?;
    if tokens.is_empty()
        || !safe(id)
        || !id.contains('.')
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
        source: "winget".into(),
    })
}
fn parse(input: &str, upgrade: bool) -> Result<List, String> {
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
        if let Some(item) = row(line, upgrade) {
            let id = item.id.to_ascii_lowercase();
            if !keys.insert(id.clone()) {
                duplicate.insert(id);
            }
            result.packages.push(item)
        } else if line.contains('.') || line.contains('…') {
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
    if result.packages.is_empty() && result.skipped > 0 {
        return Err(UNREADABLE.into());
    }
    Ok(result)
}
fn query_args(id: Option<&str>, upgrade: bool) -> Vec<&str> {
    let mut args = vec!["list", "--source", "winget", "--disable-interactivity"];
    if upgrade {
        args.push("--upgrade-available")
    }
    if let Some(id) = id {
        args.extend(["--id", id, "--exact"])
    }
    args
}
fn install_args(p: &Package) -> Vec<&str> {
    vec![
        "upgrade",
        "--source",
        "winget",
        "--id",
        &p.id,
        "--exact",
        "--version",
        &p.available,
        "--interactive",
        "--disable-interactivity",
    ]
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

fn query(id: Option<&str>, upgrade: bool) -> Result<List, String> {
    let (code, output) = invoke(&query_args(id, upgrade), false)?;
    if matches!(code, 0x8A150014 | 0x8A15002B) && upgrade {
        return Ok(List {
            token: crate::now().to_string(),
            ..Default::default()
        });
    }
    if code != 0 {
        return Err(FAILED.into());
    }
    parse(&output, upgrade)
}
fn protected(rules: &Rules, item: &Package) -> bool {
    rules.list().iter().any(|r| {
        r.product.as_ref().is_some_and(|id| {
            id.eq_ignore_ascii_case(&item.id)
                || (r.scope.is_empty()
                    && r.label.trim().to_lowercase() == item.name.trim().to_lowercase())
        })
    })
}
pub fn check(rules: &Rules) -> Result<List, String> {
    let mut found = query(None, true)?;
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
impl List {
    fn approved(&self, token: &str, id: &str) -> Result<&Package, String> {
        if token != self.token {
            return Err(CHANGED.into());
        }
        self.packages
            .iter()
            .find(|p| p.id == id && safe(id) && p.source == "winget" && version(&p.available))
            .ok_or_else(|| CHANGED.into())
    }
    pub fn install(&self, token: &str, id: &str, rules: &Rules) -> Result<String, String> {
        let p = self.approved(token, id)?;
        if protected(rules, p) {
            return Err(crate::protection::LOCKED.into());
        }
        let current = query(Some(id), true)?;
        if current.packages.len() != 1
            || current.packages[0].id != p.id
            || current.packages[0].installed != p.installed
            || current.packages[0].available != p.available
        {
            return Err(CHANGED.into());
        }
        let (code, _) = invoke(&install_args(p), true)?;
        if code != 0 {
            return Err(INSTALL.into());
        }
        let confirmed = query(Some(id), false).is_ok_and(|list| {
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
        let args = install_args(p);
        for arg in [
            "--exact",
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
            "--silent",
            "--accept-source-agreements",
            "--accept-package-agreements",
        ] {
            assert!(!args.contains(&arg))
        }
        assert!(r.approved("stale", "Other.App").is_err());
        assert!(r.approved(&r.token, "NotIn.List").is_err());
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
