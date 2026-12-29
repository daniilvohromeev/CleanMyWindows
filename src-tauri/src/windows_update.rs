//! Windows Update Agent manages installation. Only a reviewed revision may
//! reach its installer. There is no shell URL, automatic restart or UI fallback.
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
const CHANGED: &str = "Обновление изменилось. Повторите поиск.";
const FAILED: &str = "Не удалось подтвердить установку обновления Windows.";
const TERMS: &str = "Условия обновления изменились. Проверьте их ещё раз.";
#[derive(Default, Serialize, Clone, Deserialize)]
pub struct Catalog {
    #[serde(default)]
    pub token: String,
    pub available: u32,
    pub cached: bool,
    pub updates: Vec<Update>,
}
#[derive(Default, Serialize, Clone, Deserialize)]
pub struct Update {
    pub id: String,
    pub revision: i32,
    title: String,
    bytes: u64,
    downloaded: bool,
    terms: String,
    reason: String,
}
fn guid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, c)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}
impl Catalog {
    pub fn check() -> Result<Self, String> {
        let result = crate::native::query(include_str!("update-status.ps1"), 240)?;
        let mut current: Catalog = serde_json::from_value(result).map_err(|_| CHANGED)?;
        let mut seen = HashSet::new();
        current.updates.retain(|p| {
            guid(&p.id)
                && p.revision > 0
                && !p.title.trim().is_empty()
                && seen.insert(p.id.to_ascii_lowercase())
        });
        current.token = crate::now().to_string();
        Ok(current)
    }
    fn parameters(&self, token: &str, id: &str, accept: bool) -> Result<String, String> {
        if token.is_empty() || token != self.token {
            return Err(CHANGED.into());
        }
        let entry = self
            .updates
            .iter()
            .find(|r| r.id == id && r.revision > 0 && r.reason.is_empty() && guid(&r.id))
            .ok_or(CHANGED)?;
        if accept == entry.terms.is_empty() {
            return Err(TERMS.into());
        }
        let proof: String = if accept {
            use sha2::{Digest, Sha256};
            Sha256::digest(entry.terms.as_bytes())
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect()
        } else {
            String::new()
        };
        let program = include_str!("update-install.ps1");
        Ok(format!("-NoProfile -NonInteractive -Command \"{program}\ntry {{exit (Install-ReviewedUpdate '{}' {} '{proof}')}} catch {{exit 16}}\"",entry.id,entry.revision))
    }
    pub fn install(&self, token: &str, id: &str, accept: bool) -> Result<&'static str, String> {
        let parameters = self.parameters(token, id, accept)?;
        install(&parameters)
    }
}
#[cfg(windows)]
fn install(parameters: &str) -> Result<&'static str, String> {
    let exe = crate::native::system_dir()
        .ok_or(FAILED)?
        .join("WindowsPowerShell/v1.0/powershell.exe");
    let code = crate::native::consent(&exe, parameters, 3_600_000).map_err(|_| FAILED)?;
    status(code)
}
#[cfg(not(windows))]
fn install(_: &str) -> Result<&'static str, String> {
    Err(FAILED.into())
}
#[cfg(any(windows, test))]
fn status(code: i32) -> Result<&'static str, String> {
    match code {
        0 => Ok("installed"),
        3010 => Ok("restart"),
        1223 => Err("Установка отменена.".into()),
        10 => Err(CHANGED.into()),
        11 => Err("Другая установка ещё не завершена или требуется перезагрузка.".into()),
        12 => Err("Обновление требует отдельного окна. Установка не начата.".into()),
        13 => Err(TERMS.into()),
        14 => Err("Не удалось загрузить обновление Windows.".into()),
        _ => Err(FAILED.into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_reviewed_revision_and_approved_terms_can_reach_the_installer() {
        let id = "bc93040e-a21c-486a-8fb1-3cc52c0bb255";
        let mut list = Catalog {
            token: "current".into(),
            updates: vec![Update {
                id: id.into(),
                revision: 123,
                title: "test ' title".into(),
                terms: "displayed licence".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        assert!(list.parameters("expired", id, true).is_err());
        assert!(list.parameters("current", id, false).is_err());
        let params = list.parameters("current", id, true).unwrap();
        assert_eq!(params.matches('"').count(), 2);
        assert!(params.contains(&format!("'{id}' 123 ")));
        assert!(!params.contains("displayed licence") && !params.contains("test ' title"));
        assert!(
            params.contains("ForceQuiet=$true") && params.contains("AllowSourcePrompts=$false")
        );
        list.updates[0].reason = "interactive".into();
        assert!(list.parameters("current", id, true).is_err());
        list.updates[0].reason.clear();
        list.updates[0].terms.clear();
        assert!(list.parameters("current", id, false).is_ok());
        list.updates[0].id = "other".into();
        assert!(list.parameters("current", "other", false).is_err());
        assert!(status(1223).is_err() && status(16).is_err());
        assert_eq!(status(3010).unwrap(), "restart");
    }
}
