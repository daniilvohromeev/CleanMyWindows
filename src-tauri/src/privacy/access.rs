//! Only change explicit per-package choices in the signed-in user's existing
//! consent entries. Never create an entry, override a global switch or policy,
//! or turn on access that this session didn't revoke.
use super::{Permissions, Rules};
#[derive(Default)]
pub struct AccessReview {
    #[cfg(windows)]
    reviewed: Permissions,
    #[cfg(windows)]
    changes: std::collections::HashMap<(String, String), u64>,
}
#[cfg(not(windows))]
impl AccessReview {
    pub fn refresh(
        &mut self,
        _: Option<(String, String)>,
        _: &Rules,
    ) -> Result<Permissions, String> {
        Err("Требуется Windows".into())
    }
}
#[cfg(any(test, windows))]
fn action(
    value: &str,
    desktop: bool,
    editable: bool,
    revision: u64,
    changed: Option<u64>,
) -> Option<&'static str> {
    if desktop || !editable || revision == 0 {
        return None;
    }
    match value {
        "Allow" => Some("revoke"),
        "Deny" if changed == Some(revision) => Some("restore"),
        _ => None,
    }
}
#[cfg(windows)]
mod platform {
    use super::*;
    use crate::privacy::{permission, Access};
    use winreg::{
        enums::{KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ},
        RegKey, HKCU, HKLM,
    };
    const STORE: &str =
        r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";
    const CATEGORIES: [(&str, &str); 12] = [
        ("camera", "webcam"),
        ("microphone", "microphone"),
        ("location", "location"),
        ("contacts", "contacts"),
        ("calendar", "appointments"),
        ("documents", "documentsLibrary"),
        ("pictures", "picturesLibrary"),
        ("videos", "videosLibrary"),
        ("music", "musicLibrary"),
        ("filesystem", "broadFileSystemAccess"),
        ("account", "userAccountInformation"),
        ("notifications", "userNotificationListener"),
    ];
    const CHANGED: &str = "Разрешение изменилось. Обновите список.";
    const DENIED: &str = "Не удалось изменить разрешение для этого приложения.";
    fn unmanaged() -> bool {
        // Fail closed on managed PCs, including when policy is unreadable.
        [
            r"SOFTWARE\Policies\Microsoft\Windows\AppPrivacy",
            r"SOFTWARE\Microsoft\PolicyManager\current\device\Privacy",
        ]
        .iter()
        .all(|path| match HKLM.open_subkey(path) {
            Ok(k) => k.enum_values().next().is_none() && k.enum_keys().next().is_none(),
            Err(e) => e.kind() == std::io::ErrorKind::NotFound,
        })
    }
    fn eligible(app: &str, rules: &Rules) -> bool {
        let Some((name, publisher)) = app.rsplit_once('_') else {
            return false;
        };
        !name.is_empty()
            && publisher.len() == 13
            && app.is_ascii()
            && app
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
            && !rules.product(app, name)
            && crate::remnants::registered(app) == Some(true)
    }
    fn revision(entry: &RegKey) -> Option<u64> {
        let t = entry.query_info().ok()?.last_write_time;
        Some((t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64)
    }
    fn value(entry: &RegKey) -> Option<String> {
        if entry.get_raw_value("Value").ok()?.vtype != REG_SZ {
            return None;
        }
        entry.get_value("Value").ok()
    }
    fn write(
        entry: &RegKey,
        expected: u64,
        change: &str,
        previous: Option<u64>,
    ) -> Result<u64, String> {
        let before = value(entry).ok_or(CHANGED)?;
        if revision(entry) != Some(expected)
            || action(&before, false, true, expected, previous) != Some(change)
        {
            return Err(CHANGED.into());
        }
        let next = if change == "revoke" { "Deny" } else { "Allow" };
        entry.set_value("Value", &next).map_err(|_| DENIED)?;
        if value(entry).as_deref() != Some(next) {
            return Err(DENIED.into());
        }
        revision(entry).ok_or_else(|| DENIED.to_owned())
    }
    struct Scan<'a> {
        out: Permissions,
        review: &'a AccessReview,
        rules: &'a Rules,
        editable: bool,
        stamp: u64,
    }
    impl Scan<'_> {
        fn read(&mut self, key: &RegKey, group: &str, desktop: bool) {
            for app in key.enum_keys().flatten().take(5000) {
                let Ok(entry) = key.open_subkey(&app) else {
                    self.out.missing.push(group.to_owned());
                    continue;
                };
                if !desktop && app == "NonPackaged" {
                    self.read(&entry, group, true);
                    continue;
                }
                let rev = revision(&entry).unwrap_or_default();
                let state = value(&entry);
                let operation = if !desktop && self.editable && eligible(&app, self.rules) {
                    let previous = self
                        .review
                        .changes
                        .get(&(group.into(), app.clone()))
                        .copied();
                    action(
                        state.as_deref().unwrap_or_default(),
                        desktop,
                        true,
                        rev,
                        previous,
                    )
                } else {
                    None
                };
                self.out.rows.push(Access {
                    id: format!("{}-{}", self.stamp, self.out.rows.len()),
                    group: group.into(),
                    desktop,
                    status: permission(state.as_deref()),
                    revision: rev,
                    action: operation,
                    app: if desktop { app.replace('#', "\\") } else { app },
                });
            }
        }
    }
    impl AccessReview {
        pub fn refresh(
            &mut self,
            change: Option<(String, String)>,
            rules: &Rules,
        ) -> Result<Permissions, String> {
            let store = HKCU
                .open_subkey(STORE)
                .map_err(|_| "Нет доступа к сведениям о разрешениях")?;
            let editable = unmanaged();
            if let Some((id, op)) = change {
                let old = std::mem::take(&mut self.reviewed);
                let row = old
                    .rows
                    .into_iter()
                    .find(|r| r.id == id && !r.desktop && r.action == Some(&op))
                    .ok_or(CHANGED)?;
                if !editable || !eligible(&row.app, rules) {
                    return Err(CHANGED.into());
                }
                let (_, key) = CATEGORIES
                    .iter()
                    .find(|(group, _)| row.group == *group)
                    .ok_or(CHANGED)?;
                let entry = store
                    .open_subkey(key)
                    .and_then(|k| {
                        k.open_subkey_with_flags(&row.app, KEY_QUERY_VALUE | KEY_SET_VALUE)
                    })
                    .map_err(|_| DENIED)?;
                let identity = (row.group, row.app);
                let updated = write(
                    &entry,
                    row.revision,
                    &op,
                    self.changes.get(&identity).copied(),
                )?;
                if op == "revoke" {
                    self.changes.insert(identity, updated);
                } else {
                    self.changes.remove(&identity);
                }
            }
            let mut scan = Scan {
                out: Permissions::default(),
                review: self,
                rules,
                editable,
                stamp: crate::now(),
            };
            for (group, key) in CATEGORIES {
                match store.open_subkey(key) {
                    Ok(k) => scan.read(&k, group, false),
                    Err(_) => scan.out.missing.push(group.to_owned()),
                }
            }
            scan.out.missing.sort();
            scan.out.missing.dedup();
            self.reviewed = scan.out;
            Ok(self.reviewed.clone())
        }
    }
    #[cfg(test)]
    #[test]
    fn only_a_saved_revocation_can_be_restored() {
        let path = format!(
            r"Software\CleanMyWindowsTests\Consent-{}-{}",
            std::process::id(),
            crate::now()
        );
        let (key, _) = HKCU.create_subkey(&path).unwrap();
        key.set_value("Value", &"Allow").unwrap();
        let old = revision(&key).unwrap();
        assert!(write(&key, old.wrapping_add(1), "revoke", None).is_err());
        let changed = write(&key, old, "revoke", None).unwrap();
        assert_eq!(value(&key).as_deref(), Some("Deny"));
        assert!(write(&key, changed, "restore", None).is_err());
        write(&key, changed, "restore", Some(changed)).unwrap();
        assert_eq!(value(&key).as_deref(), Some("Allow"));
        drop(key);
        HKCU.delete_subkey(&path).unwrap();
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn cannot_grant_new_permissions_or_change_desktop_and_policy_entries() {
        use super::action;
        assert_eq!(action("Allow", false, true, 12, None), Some("revoke"));
        assert_eq!(action("Deny", false, true, 14, Some(14)), Some("restore"));
        assert_eq!(action("Deny", false, true, 14, Some(13)), None);
        assert_eq!(action("Deny", false, true, 14, None), None);
        assert_eq!(action("Prompt", false, true, 14, Some(14)), None);
        assert_eq!(action("Allow", false, false, 14, None), None);
        assert_eq!(action("Allow", true, true, 14, None), None);
        assert_eq!(action("Allow", false, true, 0, None), None);
    }
}
