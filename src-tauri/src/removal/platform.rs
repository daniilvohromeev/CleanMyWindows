use super::*;
use sha2::{Digest, Sha256};
use std::{io, os::windows::process::CommandExt, process::Command};
use windows_sys::Win32::{Foundation::LocalFree, UI::Shell::CommandLineToArgvW};
use winreg::{RegKey, HKCU, HKLM};

const SOFTWARE: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
const X86: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";

fn product_code(s: &str) -> bool {
    s.len() == 38
        && s.starts_with('{')
        && s.ends_with('}')
        && s.as_bytes()[1..37].iter().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                *b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
fn string(key: &RegKey, name: &str) -> String {
    key.get_value::<String, _>(name)
        .unwrap_or_default()
        .trim()
        .to_owned()
}
pub fn inventory() -> Result<Vec<Product>, String> {
    let mut out = vec![];
    for (user, hive) in [(true, &HKCU), (false, &HKLM)] {
        for parent in [SOFTWARE, X86] {
            let branch = match hive.open_subkey(parent) {
                Ok(k) => k,
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                Err(_) => return Err("Нет доступа к списку установленных программ".into()),
            };
            for keyname in branch.enum_keys().flatten() {
                let Ok(key) = branch.open_subkey(&keyname) else {
                    continue;
                };
                let name = string(&key, "DisplayName");
                if name.is_empty()
                    || key.get_value::<u32, _>("SystemComponent").ok() == Some(1)
                    || !string(&key, "ParentKeyName").is_empty()
                {
                    continue;
                }
                let location = format!("{parent}\\{keyname}");
                let id = Sha256::digest(format!("{user}:{location}:{name}").as_bytes())
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect::<String>();
                let msi = (product_code(&keyname)
                    && key.get_value::<u32, _>("WindowsInstaller").ok() == Some(1))
                .then_some(keyname);
                let command = if key.get_value::<u32, _>("NoRemove").ok() == Some(1) {
                    String::new()
                } else {
                    string(&key, "UninstallString")
                };
                out.push(Product {
                    id,
                    name,
                    publisher: string(&key, "Publisher"),
                    version: string(&key, "DisplayVersion"),
                    size: key.get_value::<u32, _>("EstimatedSize").unwrap_or(0) as u64 * 1024,
                    command,
                    msi,
                    location,
                    user,
                    install: string(&key, "InstallLocation").trim_matches('"').into(),
                });
            }
        }
    }
    Ok(out)
}

pub fn removed(app: &Product) -> Result<bool, String> {
    let hive = if app.user { &HKCU } else { &HKLM };
    match hive.open_subkey(&app.location) {
        Ok(_) => Ok(false),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(_) => Err("Не удалось проверить удаление. Связанные данные сохранены.".into()),
    }
}
fn split(command: &str) -> Option<Vec<String>> {
    if command.is_empty() || command.contains('\0') {
        return None;
    }
    let text: Vec<u16> = command.encode_utf16().chain(Some(0)).collect();
    let mut count = 0;
    // CommandLineToArgvW owns one contiguous allocation for argv and its strings.
    unsafe {
        let argv = CommandLineToArgvW(text.as_ptr(), &mut count);
        if argv.is_null() {
            return None;
        }
        let mut args = Vec::new();
        for &p in std::slice::from_raw_parts(argv, count as usize) {
            let mut len = 0;
            while *p.add(len) != 0 {
                len += 1
            }
            args.push(String::from_utf16_lossy(std::slice::from_raw_parts(p, len)));
        }
        LocalFree(argv.cast());
        Some(args)
    }
}
fn uninstaller(app: &Product, win: &Path) -> Option<Command> {
    if app.command.is_empty() || eq(&app.name, "CleanMyWindows") {
        return None;
    }
    if let Some(code) = &app.msi {
        let mut c = Command::new(win.join("System32/msiexec.exe"));
        c.args(["/x", code, "/norestart"]);
        return Some(c);
    }
    let args = split(&app.command)?;
    let exe = PathBuf::from(args.first()?);
    let name = exe.file_name()?.to_str()?.to_ascii_lowercase();
    if !name.ends_with(".exe")
        || !(name.starts_with("unins")
            || name.starts_with("uninst")
            || (name == "update.exe" && args.iter().any(|a| a.eq_ignore_ascii_case("--uninstall"))))
    {
        return None;
    }
    let local = dirs::data_local_dir();
    let bases = [
        std::env::var_os("ProgramFiles").map(PathBuf::from),
        std::env::var_os("ProgramFiles(x86)").map(PathBuf::from),
        local,
    ];
    if !bases
        .into_iter()
        .flatten()
        .any(|root| exe.starts_with(&root) && exe.parent() != Some(&root))
        || !valid(&exe)
        || !exe.is_file()
        || exe.to_string_lossy().starts_with(r"\\")
    {
        return None;
    }
    let mut c = Command::new(&exe);
    c.current_dir(exe.parent()?).args(&args[1..]);
    Some(c)
}
pub fn launch(app: &Product) -> Result<bool, String> {
    let win = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Недоступен Windows")?);
    let settings = || {
        Command::new(win.join("explorer.exe"))
            .arg("ms-settings:appsfeatures")
            .spawn()
            .map_err(|_| "Не удалось открыть список программ Windows".to_string())?;
        Ok(false)
    };
    let Some(mut cmd) = uninstaller(app, &win) else {
        return settings();
    };
    let status = match cmd.creation_flags(0x08000000).status() {
        Ok(status) => status,
        Err(_) => return settings(),
    };
    if !status.success() {
        return Err(format!(
            "Деинсталлятор не завершил удаление (код {}). Данные сохранены.",
            status.code().unwrap_or(-1)
        ));
    }
    Ok(true)
}

// Only inspect per-user product keys. Registry values never leave this process.
fn key_snapshot(path: &str) -> io::Result<(Vec<u8>, Vec<String>, Vec<String>)> {
    let mut hash = Sha256::new();
    let mut pending = vec![path.to_string()];
    let mut keys = vec![];
    let mut labels = vec![];
    while let Some(k) = pending.pop() {
        if keys.len() + pending.len() > 2048 || labels.len() > 10000 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let key = HKCU.open_subkey(&k)?;
        hash.update((k.len() as u64).to_le_bytes());
        hash.update(k.as_bytes());
        for pair in key.enum_values() {
            let (name, value) = pair?;
            if labels.len() >= 10000 {
                return Err(io::ErrorKind::InvalidData.into());
            }
            hash.update((name.len() as u64).to_le_bytes());
            hash.update(name.as_bytes());
            hash.update((value.vtype as i32).to_le_bytes());
            hash.update((value.bytes.len() as u64).to_le_bytes());
            hash.update(&value.bytes);
            labels.push(format!(
                "{}\\{}",
                k.trim_start_matches(path).trim_start_matches('\\'),
                if name.is_empty() {
                    "(по умолчанию)"
                } else {
                    &name
                }
            ));
        }
        for sub in key.enum_keys() {
            pending.push(format!("{k}\\{}", sub?))
        }
        keys.push(k)
    }
    Ok((hash.finalize().to_vec(), labels, keys))
}
pub fn registry(app: &Product, out: &mut Vec<Trace>, skipped: &mut usize) {
    let mut paths = HashSet::new();
    for (i, n) in names(app).iter().enumerate() {
        if let Some(v) = publisher(app) {
            paths.insert(format!("Software\\{v}\\{n}"));
        }
        if i == 0
            && app.name.len() >= 5
            && !app.publisher.is_empty()
            && !eq(n, &app.publisher)
            && !eq(n, publisher(app).unwrap_or(""))
        {
            paths.insert(format!("Software\\{n}"));
        }
    }
    for k in paths {
        match key_snapshot(&k) {
            Ok((signature, details, _)) => out.push(Trace {
                kind: "Реестр пользователя".into(),
                path: format!("HKCU\\{k}").into(),
                entries: vec![],
                registry: Some(signature),
                details,
            }),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => *skipped += 1,
        }
    }
}
pub fn delete_key(label: &str, signature: &[u8]) -> bool {
    let Some(k) = label.strip_prefix("HKCU\\") else {
        return false;
    };
    if !k.starts_with("Software\\") || k.split('\\').count() < 2 {
        return false;
    }
    let Ok((current, _, keys)) = key_snapshot(k) else {
        return false;
    };
    if current != signature {
        return false;
    }
    keys.iter().rev().all(|sub| HKCU.delete_subkey(sub).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn msi_requires_a_complete_product_code() {
        assert!(product_code("{FF600179-5570-4050-A057-0644D089CB68}"));
        assert!(!product_code("{FF600179-5570-4050-A057-0644D089CB68} /q"))
    }
    #[test]
    fn quoted_names_and_switches_are_separate_arguments() {
        assert_eq!(
            split(r#""C:\Program Files\Demo\uninstall.exe" /user"#).unwrap(),
            [r"C:\Program Files\Demo\uninstall.exe", "/user"]
        )
    }
    #[test]
    fn rejects_shell_commands() {
        let app = Product {
            command: "cmd.exe /c anything".into(),
            ..Default::default()
        };
        assert!(uninstaller(&app, Path::new(r"C:\Windows")).is_none())
    }
}

#[cfg(test)]
mod fixture {
    use super::*;

    // Opt-in integration test for an isolated Windows profile. It only creates
    // uniquely named fixtures, never runs a third party's uninstaller.
    #[test]
    #[ignore = "requires a disposable Windows user profile"]
    fn registry_and_leftovers() {
        let name = format!("CmwFixture{}", now());
        let key = format!("{SOFTWARE}\\{name}");
        let prefs = format!("Software\\CmwFixtureVendor\\{name}");
        let path = dirs::data_local_dir().unwrap().join(&name);
        assert!(
            !path.exists() && HKCU.open_subkey(&key).is_err() && HKCU.open_subkey(&prefs).is_err()
        );
        let (entry, _) = HKCU.create_subkey(&key).unwrap();
        entry.set_value("DisplayName", &name).unwrap();
        entry.set_value("Publisher", &"CmwFixtureVendor").unwrap();
        drop(entry);
        let (settings, _) = HKCU.create_subkey(&prefs).unwrap();
        settings.set_value("Color", &"Blue").unwrap();
        drop(settings);
        fs::create_dir(&path).unwrap();
        fs::write(path.join("cache.log"), "fixture").unwrap();
        let app = inventory()
            .unwrap()
            .into_iter()
            .find(|p| p.name == name)
            .unwrap();
        let mut plan = prepare(&app.id).unwrap();
        assert_eq!(plan.preview().groups.len(), 2);
        plan.approved = HashSet::from(["0".into(), "1".into()]);
        plan.started = true;
        let pending = plan.execute(HashSet::new(), true).unwrap();
        assert!(
            pending.pending && path.join("cache.log").is_file() && HKCU.open_subkey(&prefs).is_ok()
        );
        HKCU.delete_subkey(&key).unwrap();
        fs::write(path.join("created-after-review"), "keep").unwrap();
        let done = plan.execute(HashSet::new(), true).unwrap();
        assert!(!done.pending);
        assert_eq!(done.removed, 2);
        assert!(!path.join("cache.log").exists() && HKCU.open_subkey(&prefs).is_err());
        assert_eq!(done.remaining, vec![path.to_string_lossy().to_string()]);
        fs::remove_file(path.join("created-after-review")).unwrap();
        fs::remove_dir(path).unwrap()
    }
}
