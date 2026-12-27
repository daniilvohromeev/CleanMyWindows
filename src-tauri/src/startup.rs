use serde::Serialize;

#[derive(Serialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub source: String,
    pub origin: &'static str,
    pub machine: bool,
    pub product: Option<String>,
    pub publisher: Option<String>,
    pub location: String,
    pub enabled: Option<bool>,
    pub editable: bool,
    pub broken: bool,
    pub status: &'static str,
    pub destination: Option<String>,
    pub restriction: &'static str,
    #[cfg(windows)]
    #[serde(skip)]
    target: platform::Target,
}
impl Entry {
    pub fn check(&mut self, rules: &crate::protection::Rules) {
        if self
            .destination
            .as_deref()
            .is_some_and(|p| rules.covers(std::path::Path::new(p)))
            || self.product.as_ref().is_some_and(|p| rules.product("", p))
        {
            self.editable = false;
            self.restriction = "protected";
        }
    }
    pub fn folder(&self) -> Option<&std::path::Path> {
        let p = std::path::Path::new(self.destination.as_deref()?);
        if !crate::protection::local_path(p) || !crate::valid(p) || !p.is_file() {
            return None;
        }
        p.parent()
    }
}
#[cfg(not(windows))]
pub fn list() -> Result<Vec<Entry>, String> {
    Ok(vec![])
}
#[cfg(not(windows))]
pub fn change(_: &str, _: &str) -> Result<(), String> {
    Err("Требуется Windows".into())
}
#[cfg(windows)]
pub(crate) use platform::shortcut;
#[cfg(windows)]
pub use platform::{change, list, login};
#[derive(Serialize, Default)]
pub struct Login {
    pub available: bool,
    pub registered: bool,
    pub enabled: bool,
}
#[cfg(not(windows))]
pub fn login(_: Option<bool>) -> Result<Login, String> {
    Ok(Login::default())
}
#[cfg(windows)]
mod platform {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::{fs, io::ErrorKind, path::PathBuf};
    use winreg::{
        enums::{KEY_READ, KEY_SET_VALUE, REG_BINARY, REG_EXPAND_SZ, REG_SZ},
        RegKey, RegValue, HKCU, HKLM,
    };
    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const RUN32: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
    const APPROVAL: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved";
    // A single, user-visible switch for the installed tray application.
    // No executable, arguments, value names or paths are accepted from IPC.
    const OWN: &str = "CleanMyWindows Monitor";
    const LOGIN_FAILED: &str = "Не удалось изменить запуск монитора при входе";
    fn installed(exe: &std::path::Path, local: &std::path::Path) -> Option<String> {
        let expected = local.join(r"Programs\CleanMyWindows\CleanMyWindows.exe");
        let text = exe.to_str()?;
        if !exe.as_os_str().eq_ignore_ascii_case(expected.as_os_str())
            || text.contains(['"', '\r', '\n'])
            || text.encode_utf16().count() > 243
        {
            return None;
        }
        Some(format!(r#""{text}" --tray"#))
    }
    pub fn login(change: Option<bool>) -> Result<Login, String> {
        let exe = std::env::current_exe().map_err(|_| LOGIN_FAILED)?;
        let base = dirs::data_local_dir().ok_or(LOGIN_FAILED)?;
        let Some(command) = installed(&exe, &base).filter(|_| crate::valid(&exe)) else {
            return if change == Some(true) {
                Err(LOGIN_FAILED.into())
            } else {
                Ok(Login::default())
            };
        };
        let open = || -> Result<Option<String>, String> {
            match HKCU
                .open_subkey(RUN)
                .and_then(|k| k.get_value::<String, _>(OWN))
            {
                Ok(v) => Ok(Some(v)),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
                Err(_) => Err(LOGIN_FAILED.into()),
            }
        };
        let value = open()?;
        if value.as_ref().is_some_and(|v| v != &command) {
            return if change == Some(true) {
                Err(LOGIN_FAILED.into())
            } else {
                Ok(Login::default())
            };
        }
        let allowed = Target::Run(false, RUN, OWN.into(), command.clone()).state() == Some(true);
        match change {
            Some(true) if value.is_none() && allowed => {
                let (k, _) = HKCU.create_subkey(RUN).map_err(|_| LOGIN_FAILED)?;
                if k.get_raw_value(OWN).is_ok() {
                    return Err(LOGIN_FAILED.into());
                }
                k.set_value(OWN, &command).map_err(|_| LOGIN_FAILED)?;
            }
            Some(false) if value.is_some() => {
                let k = HKCU
                    .open_subkey_with_flags(RUN, KEY_READ | KEY_SET_VALUE)
                    .map_err(|_| LOGIN_FAILED)?;
                if k.get_value::<String, _>(OWN).ok().as_ref() != Some(&command) {
                    return Err(LOGIN_FAILED.into());
                }
                k.delete_value(OWN).map_err(|_| LOGIN_FAILED)?;
            }
            _ => (),
        }
        let registered = open()?.as_ref() == Some(&command);
        if change == Some(true) && (!registered || !allowed) {
            return Err("Запуск монитора отключён в Windows".into());
        }
        if change == Some(false) && registered {
            return Err(LOGIN_FAILED.into());
        }
        Ok(Login {
            registered,
            available: true,
            enabled: registered && allowed,
        })
    }
    #[derive(Debug)]
    pub(super) enum Target {
        Run(bool, &'static str, String, String),
        Shortcut(bool, PathBuf),
    }
    // Read the stored path without invoking Resolve or launching the target.
    pub(crate) fn shortcut(path: &std::path::Path) -> Option<PathBuf> {
        use windows::{
            core::{Interface, HSTRING},
            Win32::{
                System::Com::{
                    CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
                    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, STGM_READ,
                },
                UI::Shell::{IShellLinkW, ShellLink, SLGP_RAWPATH},
            },
        };
        if !crate::valid(path) || !path.is_file() {
            return None;
        }
        struct Guard;
        impl Drop for Guard {
            fn drop(&mut self) {
                unsafe { CoUninitialize() }
            }
        }
        let mut buffer = vec![0u16; 32768];
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok().ok()?;
            let _guard = Guard;
            let link: IShellLinkW =
                CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
            let file: IPersistFile = link.cast().ok()?;
            file.Load(&HSTRING::from(path.as_os_str()), STGM_READ)
                .ok()?;
            link.GetPath(&mut buffer, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)
                .ok()?;
        }
        let end = buffer.iter().position(|v| *v == 0)?;
        if end == 0 || end + 1 >= buffer.len() {
            return None;
        }
        Some(PathBuf::from(String::from_utf16(&buffer[..end]).ok()?))
    }
    fn check_path(target: Option<&std::path::Path>) -> &'static str {
        let Some(p) = target.filter(|p| {
            crate::protection::local_path(p)
                && p.extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
        }) else {
            return "unknown";
        };
        if !crate::volumes::anchor(p).is_dir() {
            return "disconnected";
        }
        match p.try_exists() {
            Ok(true) if p.is_file() => "present",
            Ok(false) => "missing",
            _ => "unknown",
        }
    }
    // Expose an executable only. Commands, switches and arguments may contain
    // sensitive text. Expand a small allow-list of ordinary Windows paths.
    fn program_path(command: &str) -> Option<String> {
        let cmd = command.trim();
        let executable = if let Some(rest) = cmd.strip_prefix('"') {
            let (path, tail) = rest.split_once('"')?;
            if !tail.is_empty() && !tail.starts_with(char::is_whitespace) {
                return None;
            }
            path
        } else {
            let lower = cmd.to_ascii_lowercase();
            let idx = lower
                .match_indices(".exe")
                .find(|(i, _)| {
                    let tail = &cmd[i + 4..];
                    tail.is_empty() || tail.starts_with(char::is_whitespace)
                })?
                .0;
            &cmd[..idx + 4]
        };
        if !executable.to_ascii_lowercase().ends_with(".exe") || executable.contains('"') {
            return None;
        }
        let path = if let Some(variable) = executable.strip_prefix('%') {
            let (name, tail) = variable.split_once('%')?;
            if ![
                "programfiles",
                "programfiles(x86)",
                "appdata",
                "localappdata",
                "userprofile",
                "systemroot",
                "windir",
                "programdata",
            ]
            .contains(&name.to_ascii_lowercase().as_str())
                || !tail.starts_with('\\')
            {
                return None;
            }
            std::env::var(name).ok()? + tail
        } else {
            executable.to_owned()
        };
        (crate::protection::local_path(std::path::Path::new(&path))
            && !path.contains(" -")
            && !path.contains(" /"))
        .then_some(path)
    }
    impl Target {
        fn key(&self) -> (&'static RegKey, String, String) {
            let (machine, area, name) = match self {
                Self::Run(m, k, n, _) => (*m, if *k == RUN32 { "Run32" } else { "Run" }, n.clone()),
                Self::Shortcut(m, p) => (
                    *m,
                    "StartupFolder",
                    p.file_name().unwrap().to_string_lossy().to_string(),
                ),
            };
            (
                if machine { HKLM } else { HKCU },
                format!("{APPROVAL}\\{area}"),
                name,
            )
        }
        fn machine(&self) -> bool {
            match self {
                Self::Run(m, ..) | Self::Shortcut(m, _) => *m,
            }
        }
        fn state(&self) -> Option<bool> {
            let (hive, path, name) = self.key();
            match hive.open_subkey(path).and_then(|k| k.get_raw_value(&name)) {
                Ok(raw) if raw.vtype == REG_BINARY && raw.bytes.len() == 12 => {
                    match &raw.bytes[..4] {
                        [2, 0, 0, 0] => Some(true),
                        [3, 0, 0, 0] => Some(false),
                        _ => None,
                    }
                }
                Err(e) if e.kind() == ErrorKind::NotFound => Some(true),
                _ => None,
            }
        }
        fn identity(&self) -> String {
            let mut sha = Sha256::new();
            sha.update(format!("{self:?}:{:?}", self.state()));
            if let Self::Shortcut(_, p) = self {
                if let Ok(bytes) = fs::read(p) {
                    sha.update(bytes)
                }
            }
            sha.finalize().iter().map(|x| format!("{x:02x}")).collect()
        }
        fn row(self) -> Entry {
            let (name, location, origin) = match &self {
                Self::Run(_, k, n, cmd) => {
                    let path = program_path(cmd).unwrap_or_else(|| "Запись реестра".into());
                    (
                        n.clone(),
                        path.to_string(),
                        if *k == RUN32 { "Run32" } else { "Run" },
                    )
                }
                Self::Shortcut(_, p) => (
                    p.file_stem().unwrap().to_string_lossy().into_owned(),
                    p.display().to_string(),
                    "Ярлык",
                ),
            };
            let machine = self.machine();
            let source = format!(
                "{} {origin}",
                if machine {
                    "Все пользователи"
                } else {
                    "Мой профиль"
                }
            );
            let enabled = self.state();
            let dest = match &self {
                Self::Run(..) => Some(PathBuf::from(&location)),
                Self::Shortcut(_, p) => shortcut(p),
            }
            .filter(|p| crate::protection::local_path(p));
            let status = check_path(dest.as_deref());
            let destination = dest.and_then(|p| p.to_str().map(str::to_owned));
            let check = format!(
                "{name} {location} {}",
                destination.as_deref().unwrap_or_default()
            )
            .to_lowercase();
            let protected = [
                "securityhealth",
                "windows defender",
                "antivirus",
                "windows security",
                "\\windows\\",
                "%windir%",
                "%systemroot%",
                "msmpeng",
                "отключение защиты",
                "defender",
                "crowdstrike",
                "sentinelone",
                "sophos",
                "malwarebytes",
                "eset",
                "kaspersky",
                "bitdefender",
                "avast",
                "symantec",
                "mcafee",
                "endpoint protection",
                "falcon sensor",
            ]
            .iter()
            .any(|k| check.contains(k));
            let editable = !machine && !protected && enabled.is_some() && !name.trim().is_empty();
            let restriction = if machine {
                "machine"
            } else if protected {
                "protected"
            } else if !editable {
                "unknown"
            } else {
                ""
            };
            Entry {
                broken: status == "missing",
                status,
                destination,
                restriction,
                machine,
                origin,
                product: None,
                publisher: None,
                id: self.identity(),
                name,
                source,
                location,
                enabled,
                editable,
                target: self,
            }
        }
    }
    pub fn list() -> Result<Vec<Entry>, String> {
        let mut out = vec![];
        for (machine, hive) in [(false, &HKCU), (true, &HKLM)] {
            for path in [RUN, RUN32] {
                if let Ok(key) = hive.open_subkey(path) {
                    for (name, value) in key.enum_values().flatten() {
                        if !matches!(value.vtype, REG_SZ | REG_EXPAND_SZ) {
                            continue;
                        }
                        if let Ok(command) = key.get_value::<String, _>(&name) {
                            out.push(Target::Run(machine, path, name, command).row())
                        }
                    }
                }
            }
            let root = if machine {
                std::env::var_os("ProgramData").map(PathBuf::from)
            } else {
                dirs::data_dir()
            };
            let Some(base) = root else { continue };
            let dir = base.join("Microsoft/Windows/Start Menu/Programs/Startup");
            if !crate::valid(&dir) {
                continue;
            }
            for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
                let p = entry.path();
                if p.extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("lnk"))
                    && crate::valid(&p)
                    && p.is_file()
                    && entry.metadata().is_ok_and(|m| m.len() <= 1024 * 1024)
                {
                    out.push(Target::Shortcut(machine, p).row())
                }
            }
        }
        let products = crate::removal::inventory().unwrap_or_default();
        for row in &mut out {
            if let Some(app) = row
                .destination
                .as_deref()
                .and_then(|s| crate::removal::product_for(std::path::Path::new(s), &products))
            {
                row.product = Some(app.name.clone());
                row.publisher = (!app.publisher.is_empty()).then(|| app.publisher.clone());
                if !app.block.is_empty() {
                    row.editable = false;
                    row.restriction = "protected";
                }
            }
        }
        out.sort_by_key(|r| (!r.editable, r.name.to_lowercase()));
        Ok(out)
    }
    pub fn change(id: &str, action: &str) -> Result<(), String> {
        let msg = "Запись изменилась. Обновите список.";
        let entry = list()?.into_iter().find(|r| r.id == id).ok_or(msg)?;
        if !entry.editable {
            return Err("Системная запись доступна только для просмотра".into());
        }
        let t = entry.target;
        let (hive, path, name) = t.key();
        if t.identity() != id {
            return Err(msg.into());
        }
        if action == "remove" {
            match &t {
                Target::Run(false, source, n, expected) => {
                    let key = hive
                        .open_subkey_with_flags(source, KEY_SET_VALUE | KEY_READ)
                        .map_err(|_| msg)?;
                    if key.get_value::<String, _>(n).ok().as_ref() != Some(expected) {
                        return Err(msg.into());
                    }
                    key.delete_value(n)
                        .map_err(|_| "Не удалось убрать запись входа")?
                }
                Target::Shortcut(false, p) if crate::valid(p) => {
                    fs::remove_file(p).map_err(|_| "Не удалось удалить ярлык")?
                }
                _ => return Err(msg.into()),
            }
            if let Ok(k) = hive.open_subkey_with_flags(path, KEY_SET_VALUE) {
                let _ = k.delete_value(name);
            }
            return Ok(());
        }
        let enable = match action {
            "enable" => true,
            "disable" => false,
            _ => return Err("Неизвестное действие".into()),
        };
        if entry.enabled == Some(enable) {
            return Ok(());
        }
        // Only modify the status of an existing startup item. No Run command is ever written.
        let mut bytes = vec![0u8; 12];
        bytes[0] = if enable { 2 } else { 3 };
        if !enable {
            let ticks = crate::now() / 100 + 116444736000000000;
            bytes[4..].copy_from_slice(&ticks.to_le_bytes());
        }
        let (key, _) = hive
            .create_subkey(path)
            .map_err(|_| "Нет доступа к параметрам автозагрузки")?;
        key.set_raw_value(
            name,
            &RegValue {
                bytes: bytes.into(),
                vtype: REG_BINARY,
            },
        )
        .map_err(|_| "Windows не приняла изменение")?;
        if t.state() != Some(enable) {
            return Err(msg.into());
        }
        Ok(())
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn only_the_installed_app_can_launch_the_tray() {
            let base = std::path::Path::new(r"C:\Users\Fixture\AppData\Local");
            let exe = base.join(r"Programs\CleanMyWindows\CleanMyWindows.exe");
            let line = installed(&exe, base).unwrap();
            assert!(line.ends_with(r#".exe" --tray"#));
            assert!(installed(&base.join("CleanMyWindows.exe"), base).is_none());
            assert!(installed(&base.join("Programs/Other/Test.exe"), base).is_none());
        }
        #[test]
        fn program_names_never_show_switches() {
            assert_eq!(
                program_path(r#""C:\App Dir\tool.exe" --open "some.exe""#).as_deref(),
                Some(r"C:\App Dir\tool.exe")
            );
            assert_eq!(
                program_path(r"C:\App Dir\tool.Exe -another").as_deref(),
                Some(r"C:\App Dir\tool.Exe")
            );
            for line in [
                r"relative.exe",
                r#"shell:AppsFolder --key=secret.exe"#,
                r#"cmd --private C:\Test\hello.exe"#,
                r#"C:\tool.exe.txt"#,
                r#"\\server\test.exe"#,
            ] {
                assert!(program_path(line).is_none());
            }
        }
        #[test]
        fn target_status_does_not_conflate_missing_and_unavailable() {
            let tmp = tempfile::tempdir().unwrap();
            let exe = tmp.path().join("test.exe");
            assert_eq!(check_path(Some(&exe)), "missing");
            fs::write(&exe, b"test").unwrap();
            assert_eq!(check_path(Some(&exe)), "present");
            assert_eq!(check_path(None), "unknown");
            assert_eq!(
                check_path(Some(std::path::Path::new("shell:appsFolder"))),
                "unknown"
            );
        }
        #[test]
        fn system_is_read_only() {
            let e = Target::Run(true, RUN, "Windows Security".into(), "system.exe".into()).row();
            assert!(!e.editable);
            assert!(change("not-an-id", "remove").is_err())
        }
        #[test]
        #[ignore = "isolated Windows profile only"]
        fn shortcut_lifecycle() {
            let dir = dirs::data_dir()
                .unwrap()
                .join("Microsoft/Windows/Start Menu/Programs/Startup");
            fs::create_dir_all(&dir).unwrap();
            let name = format!("CmwTest{}", crate::now());
            let p = dir.join(format!("{name}.lnk"));
            fs::File::create_new(&p).unwrap();
            let get = || {
                list()
                    .unwrap()
                    .into_iter()
                    .find(|e| e.name == name)
                    .unwrap()
            };
            let initial = get();
            assert_eq!(initial.enabled, Some(true));
            change(&initial.id, "disable").unwrap();
            assert_eq!(get().enabled, Some(false));
            assert!(change(&initial.id, "remove").is_err());
            change(&get().id, "enable").unwrap();
            assert_eq!(get().enabled, Some(true));
            change(&get().id, "remove").unwrap();
            assert!(!p.exists());
        }
    }
}
