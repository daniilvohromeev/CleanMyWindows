use super::*;
use sha2::{Digest, Sha256};
use std::io;
use windows_sys::Win32::{Foundation::LocalFree, UI::Shell::CommandLineToArgvW};
use winreg::{RegKey, HKCU, HKLM};

const SOFTWARE: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
const X86: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";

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
                let msi = (super::quiet::product_code(&keyname)
                    && key.get_value::<u32, _>("WindowsInstaller").ok() == Some(1))
                .then_some(keyname);
                let command = if key.get_value::<u32, _>("NoRemove").ok() == Some(1) {
                    String::new()
                } else {
                    string(&key, "UninstallString")
                };
                let icon = string(&key, "DisplayIcon");
                let location_exe = icon
                    .rsplit_once(',')
                    .filter(|(_, n)| n.parse::<i32>().is_ok())
                    .map_or(icon.as_str(), |(path, _)| path);
                let block = if key.get_value::<u32, _>("NoRemove").ok() == Some(1)
                    || eq(&name, "CleanMyWindows")
                {
                    "system"
                } else if name.starts_with("Microsoft Visual C++")
                    && name.contains("Redistributable")
                    || name.starts_with("Microsoft Windows Desktop Runtime")
                    || name.starts_with("Microsoft .NET Runtime")
                {
                    "framework"
                } else {
                    ""
                };
                out.push(Product {
                    start: location_exe.trim().trim_matches('"').into(),
                    block: block.into(),
                    id,
                    name,
                    publisher: string(&key, "Publisher"),
                    version: string(&key, "DisplayVersion"),
                    size: key.get_value::<u32, _>("EstimatedSize").unwrap_or(0) as u64 * 1024,
                    command,
                    quiet: string(&key, "QuietUninstallString"),
                    package: None,
                    bundle: string(&key, "BundleCachePath").trim_matches('"').into(),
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
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            if let Some(code) = &app.msi {
                use windows_sys::Win32::System::ApplicationInstallationAndServicing::{
                    MsiQueryProductStateW, INSTALLSTATE_UNKNOWN,
                };
                let id: Vec<_> = code.encode_utf16().chain([0]).collect();
                return Ok(unsafe { MsiQueryProductStateW(id.as_ptr()) } == INSTALLSTATE_UNKNOWN);
            }
            Ok(true)
        }
        Err(_) => Err("Не удалось проверить удаление. Связанные данные сохранены.".into()),
    }
}
pub(super) fn split(command: &str) -> Option<Vec<String>> {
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
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Binding {
    Key {
        machine: bool,
        key: String,
        hash: Vec<u8>,
    },
    Value {
        machine: bool,
        key: String,
        name: String,
        hash: Vec<u8>,
    },
    External(External),
}
fn hive(machine: bool) -> &'static RegKey {
    if machine {
        HKLM
    } else {
        HKCU
    }
}
fn label(machine: bool, key: &str) -> String {
    format!("{}\\{key}", if machine { "HKLM" } else { "HKCU" })
}
fn key_snapshot(machine: bool, path: &str) -> io::Result<(Vec<u8>, Vec<String>, Vec<String>)> {
    let mut hash = Sha256::new();
    let mut pending = vec![path.to_string()];
    let mut keys = vec![];
    let mut labels = vec![];
    while let Some(k) = pending.pop() {
        if keys.len() + pending.len() > 2048 || labels.len() > 10000 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let key = hive(machine).open_subkey(&k)?;
        hash.update((k.len() as u64).to_le_bytes());
        hash.update(k.as_bytes());
        if k != path {
            labels.push(k[path.len() + 1..].to_string())
        }
        for pair in key.enum_values() {
            let (name, value) = pair?;
            if labels.len() >= 10000 || value.vtype == winreg::enums::REG_LINK {
                return Err(io::ErrorKind::InvalidData.into());
            }
            hash.update((name.len() as u64).to_le_bytes());
            hash.update(name.as_bytes());
            hash.update((value.vtype as i32).to_le_bytes());
            hash.update((value.bytes.len() as u64).to_le_bytes());
            hash.update(&value.bytes);
            let rel = k[path.len()..].trim_start_matches('\\');
            let display = if name.is_empty() {
                "(по умолчанию)"
            } else {
                &name
            };
            labels.push(if rel.is_empty() {
                display.to_string()
            } else {
                format!("{rel}\\{display}")
            });
        }
        for sub in key.enum_keys() {
            pending.push(format!("{k}\\{}", sub?))
        }
        keys.push(k)
    }
    Ok((hash.finalize().to_vec(), labels, keys))
}
fn value_hash(v: &winreg::RegValue) -> Vec<u8> {
    let mut hash = Sha256::new();
    hash.update((v.vtype.clone() as i32).to_le_bytes());
    hash.update(&v.bytes);
    hash.finalize().to_vec()
}
fn add_key(machine: bool, key: String, kind: &str, out: &mut Vec<Trace>, skipped: &mut usize) {
    let path = PathBuf::from(label(machine, &key));
    if out.iter().any(|t| t.path == path) {
        return;
    }
    match key_snapshot(machine, &key) {
        Ok((hash, details, _)) => out.push(Trace {
            kind: kind.into(),
            path,
            entries: vec![],
            registry: Some(Binding::Key { machine, key, hash }),
            details,
        }),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(_) => *skipped += 1,
    }
}
fn add_value(machine: bool, key: &str, name: &str, kind: &str, target: &str, out: &mut Vec<Trace>) {
    if let Ok(value) = hive(machine)
        .open_subkey(key)
        .and_then(|k| k.get_raw_value(name))
    {
        out.push(Trace {
            kind: kind.into(),
            path: format!("{} → {}", label(machine, key), name).into(),
            entries: vec![],
            registry: Some(Binding::Value {
                machine,
                key: key.into(),
                name: name.into(),
                hash: value_hash(&value),
            }),
            details: vec![target.to_string()],
        })
    }
}
fn exe_path(raw: &str) -> Option<PathBuf> {
    let s = raw.trim();
    let text = if s.starts_with('"') {
        s.get(1..)?.split('"').next()?
    } else {
        let end = s.to_ascii_lowercase().find(".exe")? + 4;
        if !s[end..].is_empty() && !s[end..].starts_with([' ', ',', '\t']) {
            return None;
        }
        &s[..end]
    };
    let p = PathBuf::from(text.to_lowercase());
    (p.is_absolute()
        && text.as_bytes().get(1) == Some(&b':')
        && p.extension().is_some_and(|x| x == "exe")
        && !p
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir)))
    .then_some(p)
}
fn owned(raw: &str, roots: &[PathBuf]) -> Option<PathBuf> {
    let exe = exe_path(raw)?;
    roots
        .iter()
        .any(|p| exe.starts_with(p) && exe != *p)
        .then_some(exe)
}
fn commands(
    machine: bool,
    base: &str,
    n: &str,
    roots: &[PathBuf],
    out: &mut Vec<Trace>,
    skipped: &mut usize,
) {
    let k = format!("{base}\\{n}");
    let Ok(entry) = hive(machine).open_subkey(&k) else {
        return;
    };
    let Ok(shell) = entry.open_subkey("shell") else {
        return;
    };
    let mut names = vec![];
    for verb in shell.enum_keys() {
        let Ok(verb) = verb else { return };
        let Ok(command) = shell.open_subkey(format!("{verb}\\command")) else {
            return;
        };
        if owned(&string(&command, ""), roots).is_none() {
            return;
        }
        names.push(verb)
    }
    if names.is_empty() {
        return;
    }
    if base.ends_with("Applications") {
        add_key(machine, k, "Регистрация EXE", out, skipped)
    } else {
        // Never delete a shared ProgID, file extension or UserChoice. Restrict changes
        // to the command subtree that addresses this executable.
        for verb in names {
            add_key(
                machine,
                format!("{k}\\shell\\{verb}\\command"),
                "Команда открытия",
                out,
                skipped,
            )
        }
    }
}
pub fn registry(
    app: &Product,
    others: &[Product],
    out: &mut Vec<Trace>,
    skipped: &mut usize,
    withheld: &mut Vec<Withheld>,
) {
    let mut paths = HashSet::new();
    let product_names = names(app);
    for (i, n) in product_names.iter().enumerate() {
        if let Some(v) = publisher(app) {
            paths.insert(format!("{v}\\{n}"));
        }
        if i == 0
            && n.len() >= 5
            && !app.publisher.is_empty()
            && !eq(n, &app.publisher)
            && !eq(n, publisher(app).unwrap_or(""))
            && !others
                .iter()
                .any(|p| p.id != app.id && publisher(p).is_some_and(|v| eq(v, n)))
        {
            paths.insert(n.clone());
        }
    }
    // Preserve lexical ownership after uninstall even if the program directory
    // no longer exists. Never treat a whole publisher root as a match.
    let mut roots = vec![];
    for (kind, path) in roots_for(app) {
        if kind != "Установка" && kind != "Локальные данные" {
            continue;
        }
        if shared(&path, app, others) {
            continue;
        }
        let path = PathBuf::from(path.to_string_lossy().to_lowercase());
        if !roots.contains(&path) {
            roots.push(path)
        }
    }
    for machine in [false, true] {
        let h = hive(machine);
        for base in [r"Software", r"Software\WOW6432Node"] {
            for tail in &paths {
                add_key(
                    machine,
                    format!("{base}\\{tail}"),
                    "Настройки в реестре",
                    out,
                    skipped,
                )
            }
            let cv = format!("{base}\\Microsoft\\Windows\\CurrentVersion");
            for area in ["Run", "RunOnce"] {
                let k = format!("{cv}\\{area}");
                if let Ok(key) = h.open_subkey(&k) {
                    for (n, _) in key.enum_values().flatten() {
                        if let Some(exe) = owned(&string(&key, &n), &roots) {
                            add_value(
                                machine,
                                &k,
                                &n,
                                "Автозагрузка",
                                &exe.display().to_string(),
                                out,
                            );
                            if area == "Run" {
                                let area = if base == "Software" { "Run" } else { "Run32" };
                                let approval = format!(
                                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\{area}"
                                );
                                add_value(
                                    machine,
                                    &approval,
                                    &n,
                                    "Состояние автозагрузки",
                                    &exe.display().to_string(),
                                    out,
                                )
                            }
                        }
                    }
                }
            }
            let k = format!("{cv}\\App Paths");
            if let Ok(branch) = h.open_subkey(&k) {
                for name in branch.enum_keys().flatten() {
                    if let Ok(key) = branch.open_subkey(&name) {
                        if owned(&string(&key, ""), &roots).is_some() {
                            add_key(
                                machine,
                                format!("{k}\\{name}"),
                                "Путь к приложению",
                                out,
                                skipped,
                            )
                        }
                    }
                }
            }
            for (relative, kind) in [
                (
                    r"Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers",
                    "Параметры совместимости",
                ),
                (r"Microsoft\DirectX\UserGpuPreferences", "Параметры графики"),
            ] {
                let key = format!(r"{base}\{relative}");
                if let Ok(branch) = h.open_subkey(&key) {
                    for (name, _) in branch.enum_values().flatten() {
                        if let Some(exe) = owned(&name, &roots) {
                            // Only a value with the complete absolute image
                            // path as its name. Never remove the parent key.
                            if eq(&name, &exe.to_string_lossy()) {
                                add_value(machine, &key, &name, kind, &name, out);
                            }
                        }
                    }
                }
            }
            let classes = format!("{base}\\Classes");
            let applications = format!("{classes}\\Applications");
            if let Ok(branch) = h.open_subkey(&applications) {
                for n in branch.enum_keys().flatten() {
                    commands(machine, &applications, &n, &roots, out, skipped)
                }
            }
            if let Ok(branch) = h.open_subkey(&classes) {
                for n in branch.enum_keys().flatten() {
                    if n.starts_with('.')
                        || !product_names
                            .iter()
                            .any(|p| n.to_lowercase().starts_with(&p.to_lowercase()))
                    {
                        continue;
                    }
                    commands(machine, &classes, &n, &roots, out, skipped)
                }
            }
            let registered = format!("{base}\\RegisteredApplications");
            if let Ok(reg) = h.open_subkey(&registered) {
                for (n, _) in reg.enum_values().flatten() {
                    let cap = string(&reg, &n);
                    if paths
                        .iter()
                        .any(|s| eq(&cap, &format!("{base}\\{s}\\Capabilities")))
                    {
                        add_value(
                            machine,
                            &registered,
                            &n,
                            "Регистрация приложения",
                            &cap,
                            out,
                        )
                    }
                }
            }
        }
    }
    if !roots.is_empty() && !cfg!(test) {
        match external(&roots, None) {
            Ok(links) => {
                for link in links {
                    if link.kind == "coverage" {
                        *skipped += 1;
                        withheld.push(Withheld::new("provider", link.name));
                        continue;
                    }
                    if owned(&link.exe, &roots).is_none() {
                        continue;
                    }
                    if !link.blocked.is_empty() {
                        *skipped += 1;
                        let reason = match link.blocked.as_str() {
                            "shared" => "sharedTask",
                            "system" => "systemTask",
                            "running" => "running",
                            "dependency" => "dependency",
                            _ => "inaccessible",
                        };
                        withheld.push(Withheld {
                            reason,
                            path: link.name.into(),
                            target: link.exe,
                        });
                        continue;
                    }
                    let kind = match link.kind.as_str() {
                        "shortcut" => "Ярлык",
                        "service" => "Служба Windows",
                        "task" => "Задание планировщика",
                        _ => continue,
                    };
                    out.push(Trace {
                        kind: kind.into(),
                        path: link.name.clone().into(),
                        entries: vec![],
                        details: vec![link.exe.clone()],
                        registry: Some(Binding::External(link)),
                    });
                }
            }
            Err(_) => {
                *skipped += 1;
                withheld.push(Withheld::new("links", app.name.clone()));
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
}
#[derive(Clone, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
pub(super) struct External {
    #[serde(default)]
    blocked: String,
    kind: String,
    name: String,
    exe: String,
    signature: String,
}
fn external(roots: &[PathBuf], remove: Option<&External>) -> Result<Vec<External>, ()> {
    if remove.is_some_and(|item| !item.blocked.is_empty()) {
        return Err(());
    }
    let data =
        serde_json::to_vec(&serde_json::json!({"roots":roots,"remove":remove})).map_err(|_| ())?;
    let mut result =
        crate::native::query_input(include_str!("links.ps1"), 30, Some(data)).map_err(|_| ())?;
    let rows: Vec<External> = serde_json::from_value(result["items"].take()).map_err(|_| ())?;
    if remove.is_some_and(|link| rows.as_slice() != std::slice::from_ref(link)) {
        return Err(());
    }
    Ok(rows)
}
pub fn state(binding: &Binding) -> Option<&'static str> {
    let probe = match binding {
        Binding::Key { machine, key, hash } => {
            key_snapshot(*machine, key).map(|(current, _, _)| &current == hash)
        }
        Binding::Value {
            machine,
            key,
            name,
            hash,
        } => hive(*machine)
            .open_subkey(key)
            .and_then(|k| k.get_raw_value(name))
            .map(|v| &value_hash(&v) == hash),
        Binding::External(link) if link.kind == "shortcut" => {
            fs::symlink_metadata(&link.name).map(|_| true)
        }
        Binding::External(_) => return None,
    };
    match probe {
        Ok(true) => None,
        Ok(false) => Some("changed"),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Some("native"),
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied => Some("denied"),
        _ => Some("unverified"),
    }
}

/// The uninstaller can remove Run and leave the separate enable/disable
/// flag behind. The flag must be in the original plan, unchanged, and have
/// no replacement owner. Access errors never establish absence.
pub fn orphaned_approval(binding: &Binding) -> bool {
    let Binding::Value {
        machine, key, name, ..
    } = binding
    else {
        return false;
    };
    let login = match key.as_str() {
        r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" => {
            r"Software\Microsoft\Windows\CurrentVersion\Run"
        }
        r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32" => {
            r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"
        }
        _ => return false,
    };
    state(binding).is_none()
        && hive(*machine)
            .open_subkey(login)
            .and_then(|k| k.get_raw_value(name))
            .is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
}
pub fn unlink(binding: &Binding) -> bool {
    match binding {
        Binding::Key { machine, key, hash } => {
            let Ok((current, _, keys)) = key_snapshot(*machine, key) else {
                return false;
            };
            if &current != hash {
                return false;
            }
            keys.iter()
                .rev()
                .all(|sub| hive(*machine).delete_subkey(sub).is_ok())
        }
        Binding::Value {
            machine,
            key,
            name,
            hash,
        } => {
            let Ok(k) = hive(*machine).open_subkey_with_flags(
                key,
                winreg::enums::KEY_READ | winreg::enums::KEY_SET_VALUE,
            ) else {
                return false;
            };
            if !k.get_raw_value(name).is_ok_and(|v| &value_hash(&v) == hash) {
                return false;
            }
            k.delete_value(name).is_ok()
        }
        Binding::External(link) => external(&[], Some(link)).is_ok(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn msi_requires_a_complete_product_code() {
        use super::super::quiet::product_code;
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
        assert!(super::super::quiet::resolve(&app).is_none())
    }
}

#[cfg(test)]
mod fixture {
    use super::*;

    #[test]
    #[ignore = "Requires the NSIS fixture in a disposable Windows profile"]
    fn registry_and_quiet_removal() {
        let Some(sample) = std::env::var_os("CMW_TEST_NSIS") else {
            return;
        };
        let name = "CmwSilentRemovalFixture8461";
        let root = dirs::data_local_dir().unwrap().join(name);
        let exe = root.join("uninstall.exe");
        let key = format!(r"{SOFTWARE}\{name}");
        let pref = format!(r"Software\CmwFixtureVendor\{name}");
        let log = root.join("cache.log");
        let installed = root.join("installed.dat");
        let cancel = root.join("cancel-test");
        let later = root.join("after-review.txt");
        let binary = root.join(format!("{name}.exe"));
        let approval = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
        let existed = HKCU.open_subkey(approval).is_ok();
        let gpu = r"Software\Microsoft\DirectX\UserGpuPreferences";
        let gpu_existed = HKCU.open_subkey(gpu).is_ok();
        let unrelated = root
            .with_file_name(format!("{name}Other"))
            .join("other.exe");
        assert!(!root.try_exists().unwrap());
        for k in [&key, &pref] {
            assert_eq!(
                HKCU.open_subkey(k).unwrap_err().kind(),
                io::ErrorKind::NotFound
            );
        }
        fs::create_dir(&root).unwrap();
        fs::copy(sample, &exe).unwrap();
        fs::write(&binary, "fixture").unwrap();
        let (flag, _) = HKCU.create_subkey(approval).unwrap();
        assert!(flag.get_raw_value(name).is_err());
        flag.set_value(name, &1u32).unwrap();
        let (preferences, _) = HKCU.create_subkey(gpu).unwrap();
        for path in [&binary, &unrelated] {
            assert!(preferences.get_raw_value(path.as_os_str()).is_err());
            preferences
                .set_value(path.as_os_str(), &"GpuPreference=1;")
                .unwrap();
        }
        fs::write(&installed, "app").unwrap();
        fs::write(&log, "disposable").unwrap();
        fs::write(&cancel, "cancel").unwrap();
        let (entry, _) = HKCU.create_subkey(&key).unwrap();
        entry.set_value("DisplayName", &name).unwrap();
        entry
            .set_value("DisplayIcon", &binary.to_str().unwrap())
            .unwrap();
        entry.set_value("Publisher", &"CmwFixtureVendor").unwrap();
        entry
            .set_value("InstallLocation", &root.to_str().unwrap())
            .unwrap();
        entry
            .set_value("UninstallString", &format!("\"{}\"", exe.display()))
            .unwrap();
        drop(entry);
        let (settings, _) = HKCU.create_subkey(&pref).unwrap();
        settings.set_value("Color", &"Blue").unwrap();
        drop(settings);
        let id = inventory()
            .unwrap()
            .into_iter()
            .find(|p| p.name == name)
            .unwrap()
            .id;
        let mut plan = prepare(&id).unwrap();
        let review = plan.preview();
        assert_eq!(review.method, Some("NSIS"));
        assert!(review.groups.iter().any(|r| r.kind == "Параметры графики"));
        let all: HashSet<_> = review.groups.iter().map(|g| g.id.clone()).collect();
        // Model the flag from a previous review without registering a
        // real autostart command, even in this disposable profile.
        let mut flags = Vec::new();
        add_value(
            false,
            approval,
            name,
            "Состояние автозагрузки",
            "test",
            &mut flags,
        );
        let orphan = flags.last().unwrap().registry.as_ref().unwrap();
        assert!(orphaned_approval(orphan));
        flag.set_value(name, &2u32).unwrap();
        assert!(!orphaned_approval(orphan));
        assert!(!unlink(orphan));
        flag.set_value(name, &1u32).unwrap();
        let cancelled = plan.execute(all.clone(), false);
        assert!(matches!(cancelled,Err(e) if e.contains("отменено")));
        assert!(plan.execute(HashSet::new(), true).is_err());
        assert!(installed.exists() && log.exists() && HKCU.open_subkey(&pref).is_ok());
        fs::remove_file(cancel).unwrap();
        let mut plan = prepare(&id).unwrap();
        plan.traces.extend(flags);
        let done = plan
            .execute(
                plan.preview().groups.into_iter().map(|g| g.id).collect(),
                false,
            )
            .unwrap();
        assert!(!done.pending && !done.restart);
        assert!(flag.get_raw_value(name).is_err());
        drop(flag);
        if !existed {
            HKCU.delete_subkey(approval).unwrap();
        }
        assert!(preferences.get_raw_value(binary.as_os_str()).is_err());
        assert!(preferences.get_raw_value(unrelated.as_os_str()).is_ok());
        preferences.delete_value(unrelated.as_os_str()).unwrap();
        drop(preferences);
        if !gpu_existed {
            HKCU.delete_subkey(gpu).unwrap();
        }
        assert!(!installed.exists() && !log.exists() && !exe.exists());
        assert!(HKCU.open_subkey(&pref).is_err() && HKCU.open_subkey(&key).is_err());
        assert!(done
            .lines
            .iter()
            .any(|r| r.status == "new" && r.path == later));
        assert_eq!(fs::read(&later).unwrap(), b"New file");
        fs::remove_file(later).unwrap();
        fs::remove_dir(root).unwrap();
    }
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

#[cfg(test)]
mod link_tests {
    use super::*;
    #[test]
    fn ownership_is_per_directory_not_a_string_prefix() {
        let bases = vec![PathBuf::from(r"c:\program files\editor")];
        assert!(owned(r#""C:\Program Files\Editor\bin\editor.exe" "%1""#, &bases).is_some());
        for text in [
            r"C:\Program Files\EditorPlus\editor.exe",
            r"C:\Program Files\Editor\..\Shared\other.exe",
            r"cmd /c editor.exe",
            r"C:\Windows\editor.exe",
        ] {
            assert!(owned(text, &bases).is_none());
        }
    }
    #[test]
    #[ignore = "isolated Windows user profile only"]
    fn verified_app_paths_and_values() {
        let name = format!("CmwAssoc{}", crate::now());
        let dir = dirs::data_local_dir().unwrap().join(&name);
        let exe = dir.join("Editor.exe").display().to_string();
        let app = Product {
            name: name.clone(),
            publisher: "CmwTestVendor".to_owned(),
            id: "test".into(),
            ..Default::default()
        };
        let key = format!(r"Software\Microsoft\Windows\CurrentVersion\App Paths\{name}.exe");
        let changed = format!(r"Software\CmwAssocTest\{name}");
        assert!(HKCU.open_subkey(&key).is_err() && HKCU.open_subkey(&changed).is_err());
        let (a, _) = HKCU.create_subkey(&key).unwrap();
        a.set_value("", &exe).unwrap();
        drop(a);
        let mut groups = vec![];
        let mut skipped = 0;
        registry(&app, &[], &mut groups, &mut skipped, &mut vec![]);
        let match_key = groups
            .iter()
            .find(|t| t.kind == "Путь к приложению")
            .unwrap();
        let verified = match_key.registry.as_ref().unwrap();
        assert!(unlink(verified));
        assert_eq!(state(verified), Some("native"));
        assert!(HKCU.open_subkey(&key).is_err());
        let (k, _) = HKCU.create_subkey(&changed).unwrap();
        k.set_value("mine", &exe).unwrap();
        k.set_value("other", &"keep").unwrap();
        add_value(false, &changed, "mine", "test", &exe, &mut groups);
        k.set_value("mine", &"replaced").unwrap();
        let previous = groups.last().unwrap().registry.as_ref().unwrap();
        assert_eq!(state(previous), Some("changed"));
        assert!(!unlink(previous));
        let p = Plan {
            withheld: vec![],
            app: app.clone(),
            token: "uninstall".into(),
            traces: vec![groups.last().unwrap().clone()],
            approved: HashSet::from(["0".into()]),
            method: None,
            restart: false,
            started: true,
            skipped: 0,
        };
        assert_eq!(p.reconcile(&[], &[]).lines[0].status, "changed");
        assert_eq!(string(&k, "mine"), "replaced");
        add_value(false, &changed, "mine", "test", &exe, &mut groups);
        assert!(unlink(groups.last().unwrap().registry.as_ref().unwrap()));
        assert_eq!(string(&k, "other"), "keep");
        drop(k);
        HKCU.delete_subkey(&changed).unwrap();
    }
}
