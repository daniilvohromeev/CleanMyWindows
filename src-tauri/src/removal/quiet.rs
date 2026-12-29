//! Build a non-interactive removal from a reviewed local registration.
//! Never pass a registry command to a shell or guess switches for an unknown EXE.
#[cfg(windows)]
use super::platform;
use super::Product;
use std::path::PathBuf;
#[cfg(windows)]
use std::{fs, path::Path};

pub(super) const UNSUPPORTED: &str =
    "Программа не поддерживает удаление без окон. Ничего не изменено.";
#[cfg(windows)]
const CHANGED: &str = "Способ удаления изменился. Откройте список заново.";
#[cfg(windows)]
const FAILED: &str = "Не удалось запустить удаление. Связанные данные сохранены.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Method {
    pub name: &'static str,
    exe: PathBuf,
    args: Vec<String>,
    stamp: (u64, u64, u64, u64),
    pub machine: bool,
}

#[cfg(any(test, windows))]
pub(super) fn product_code(s: &str) -> bool {
    s.len() == 38
        && s.starts_with('{')
        && s.ends_with('}')
        && s.as_bytes()[1..37].iter().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                *b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

#[cfg(any(test, windows))]
fn msi_arguments(code: &str) -> Option<Vec<String>> {
    product_code(code).then(|| ["/x", code, "/qn", "/norestart"].map(String::from).to_vec())
}

#[cfg(any(test, windows))]
fn nsis_stub(header: &[u8]) -> bool {
    header.starts_with(b"MZ")
        && header
            .windows(16)
            .any(|s| s == b"\xef\xbe\xad\xdeNullsoftInst")
}

#[cfg(any(test, windows))]
fn flags(
    name: &str,
    args: &[String],
    declared: bool,
    inno: bool,
    nsis: bool,
) -> Option<(&'static str, Vec<String>)> {
    let n = name.to_ascii_lowercase();
    let has = |value: &str| args.iter().any(|a| a.eq_ignore_ascii_case(value));
    let removal = has("--uninstall") || has("/uninstall") || has("-uninstall");
    let unins = n.ends_with(".exe")
        && (n.starts_with("unins")
            || (declared && (n.ends_with("uninstall.exe") || n.ends_with("uninstaller.exe"))));
    if args.len() > 24
        || args.iter().any(|a| {
            a.len() > 400
                || a.contains(['\r', '\n', '\0', '"', '&', '|', '<', '>', '%'])
                || a.starts_with("_?=")
        })
        || has("/forcerestart")
        || has("/restart")
        || has("/promptrestart")
        || has("/passive")
        || has("--interactive")
    {
        return None;
    }
    if n == "update.exe"
        && has("--uninstall")
        && args.iter().all(|v| {
            matches!(
                v.to_ascii_lowercase().as_str(),
                "--uninstall" | "-s" | "--silent"
            )
        })
    {
        return Some(("Squirrel", vec!["--uninstall".into(), "-s".into()]));
    }
    if !(unins
        || removal
            && matches!(
                n.as_str(),
                "setup.exe" | "installer.exe" | "setup-x64.exe" | "maintenancetool.exe"
            ))
    {
        return None;
    }
    // Only the fixed flags below may be inferred. Retain the package's scope.
    let scope = |arg: &str| {
        matches!(
            arg.to_ascii_lowercase().as_str(),
            "/currentuser"
                | "/allusers"
                | "/user"
                | "/machine"
                | "/uninstall"
                | "--uninstall"
                | "-uninstall"
        )
    };
    if inno
        && unins
        && args.iter().all(|a| {
            scope(a)
                || matches!(
                    a.to_ascii_lowercase().as_str(),
                    "/silent" | "/verysilent" | "/norestart" | "/suppressmsgboxes" | "/sp-"
                )
        })
    {
        let mut result: Vec<_> = args.iter().filter(|v| scope(v)).cloned().collect();
        result.extend(["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"].map(String::from));
        return Some(("Inno Setup", result));
    }
    if nsis && unins && args.iter().all(|a| scope(a) || a == "/S") {
        let mut result: Vec<_> = args.iter().filter(|v| scope(v)).cloned().collect();
        result.push("/S".into());
        return Some(("NSIS", result));
    }
    let quiet = |arg: &str| {
        arg == "/S"
            || matches!(
                arg.to_ascii_lowercase().as_str(),
                "/quiet"
                    | "-quiet"
                    | "--quiet"
                    | "/silent"
                    | "--silent"
                    | "-silent"
                    | "/verysilent"
                    | "/qn"
                    | "/q"
                    | "-s"
                    | "/unattended"
                    | "--unattended"
                    | "/silentmode"
            )
    };
    let modifier = |arg: &str| {
        matches!(
            arg.to_ascii_lowercase().as_str(),
            "/norestart" | "-norestart" | "--no-restart" | "/suppressmsgboxes" | "/sp-"
        )
    };
    // Some packages put an explicit silent mode in UninstallString itself.
    // Accept only unambiguous switches there, never infer them for an unknown EXE.
    let explicit = args.iter().any(|a| {
        matches!(
            a.to_ascii_lowercase().as_str(),
            "/quiet"
                | "--quiet"
                | "-quiet"
                | "/silent"
                | "--silent"
                | "-silent"
                | "/verysilent"
                | "/qn"
        )
    });
    if (declared || explicit)
        && args.iter().any(|a| quiet(a))
        && args.iter().all(|a| scope(a) || quiet(a) || modifier(a))
        && (!nsis || args.iter().any(|v| v == "/S"))
    {
        let mut result = args.to_vec();
        if has("/verysilent") && !has("/norestart") {
            result.push("/NORESTART".into());
        }
        return Some(("quiet", result));
    }
    None
}

#[cfg(windows)]
fn signature(exe: &Path) -> Option<(u64, u64, u64, u64)> {
    if !crate::protection::local_path(exe) || !crate::valid(exe) || exe.to_str()?.starts_with(r"\\")
    {
        return None;
    }
    let metadata = fs::symlink_metadata(exe).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let (disk, file) = super::file_identity(exe)?;
    Some((disk, file, metadata.len(), crate::stamp(&metadata)?))
}

#[cfg(windows)]
fn command(raw: &str) -> Option<(PathBuf, Vec<String>)> {
    let line = raw.trim();
    if line.len() > 8192 || line.contains(['\0', '\r', '\n']) {
        return None;
    }
    if !line.starts_with('"') {
        let end = line.to_ascii_lowercase().find(".exe")? + 4;
        if !line[end..].is_empty() && !line[end..].starts_with([' ', '\t']) {
            return None;
        }
        let args = platform::split(&format!("\"{}\"{}", &line[..end], &line[end..]))?;
        return Some((PathBuf::from(args.first()?), args[1..].to_vec()));
    }
    let args = platform::split(line)?;
    Some((PathBuf::from(args.first()?), args[1..].to_vec()))
}

#[cfg(any(test, windows))]
fn chrome_args(app: &Product, args: &[String]) -> Option<Vec<String>> {
    if app.name != "Google Chrome"
        || app.publisher != "Google LLC"
        || app.version.split('.').count() != 4
        || !app.version.split('.').all(|v| v.parse::<u32>().is_ok())
        || !args.iter().any(|a| a == "--uninstall")
        || args.iter().any(|a| a == "--system-level") == app.user
        || !args.iter().all(|a| {
            matches!(
                a.as_str(),
                "--uninstall"
                    | "--system-level"
                    | "--channel=stable"
                    | "--verbose-logging"
                    | "--force-uninstall"
            )
        })
    {
        return None;
    }
    let mut out = vec!["--uninstall".into(), "--force-uninstall".into()];
    if !app.user {
        out.push("--system-level".into());
    }
    Some(out)
}
#[cfg(windows)]
fn browser_plan(
    app: &Product,
    exe: &Path,
    args: &[String],
    nsis: bool,
) -> Option<(&'static str, Vec<String>)> {
    let relative = if let Some(args) = chrome_args(app, args) {
        (
            "Chrome",
            PathBuf::from("Google/Chrome/Application")
                .join(&app.version)
                .join("Installer/setup.exe"),
            args,
        )
    } else if app.publisher == "Mozilla"
        && super::names(app).iter().any(|s| s == "Mozilla Firefox")
        && nsis
        && args.iter().all(|a| a == "/S")
    {
        (
            "Firefox",
            PathBuf::from("Mozilla Firefox/uninstall/helper.exe"),
            vec!["/S".into()],
        )
    } else {
        return None;
    };
    let expected = |root: PathBuf| {
        super::eq(
            &root.join(&relative.1).to_string_lossy().replace('/', "\\"),
            &exe.to_string_lossy().replace('/', "\\"),
        )
    };
    let matches = if app.user {
        dirs::data_local_dir().is_some_and(expected)
    } else {
        ["ProgramFiles", "ProgramFiles(x86)"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(PathBuf::from)
            .any(expected)
    };
    matches.then_some((relative.0, relative.2))
}
#[cfg(windows)]
fn bundle_plan(app: &Product, exe: &Path, args: &[String]) -> Option<(&'static str, Vec<String>)> {
    // WiX Burn publishes a reviewed quiet command and a cache path for the
    // same registered bundle. Never scan or erase the shared Package Cache.
    let key = app.location.rsplit('\\').next()?;
    let base = if app.user {
        dirs::data_local_dir()?
    } else {
        PathBuf::from(std::env::var_os("ProgramData")?)
    };
    if !product_code(key)
        || app.bundle != exe
        || !exe.extension()?.eq_ignore_ascii_case("exe")
        || exe.parent()? != base.join("Package Cache").join(key)
        || !args.iter().any(|s| s.eq_ignore_ascii_case("/uninstall"))
        || !args.iter().any(|s| s.eq_ignore_ascii_case("/quiet"))
        || !args.iter().all(|s| {
            matches!(
                s.to_ascii_lowercase().as_str(),
                "/quiet" | "/uninstall" | "/norestart"
            )
        })
    {
        return None;
    }
    Some((
        "WiX",
        vec!["/uninstall".into(), "/quiet".into(), "/norestart".into()],
    ))
}
#[cfg(windows)]
fn executable(app: &Product, line: &str, declared: bool) -> Option<Method> {
    use std::io::Read;
    let (exe, args) = command(line)?;
    let dir = exe.parent()?;
    let name = exe.file_name()?.to_str()?;
    let machine_path = ["ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .any(|b| dir != b && dir.starts_with(&b));
    let local = dirs::data_local_dir().is_some_and(|b| dir != b && dir.starts_with(b));
    let owned = super::roots_for(app).iter().any(|(kind, base)| {
        matches!(kind.as_str(), "Установка" | "Локальные данные")
            && PathBuf::from(dir.to_string_lossy().to_lowercase())
                .starts_with(PathBuf::from(base.to_string_lossy().to_lowercase()))
    });
    let exact = !app.install.as_os_str().is_empty()
        && super::eq(&dir.to_string_lossy(), &app.install.to_string_lossy())
        && dir.components().count() >= 3
        && dir.file_name()?.to_str().is_some_and(super::safe_name);
    let bundle = declared.then(|| bundle_plan(app, &exe, &args)).flatten();
    if !(owned || exact && (machine_path || local) || bundle.is_some()) {
        return None;
    }
    if declared && !app.command.is_empty() {
        let (normal, _) = command(&app.command)?;
        if !super::eq(&normal.to_string_lossy(), &exe.to_string_lossy()) {
            return None;
        }
    }
    let stamp = signature(&exe)?;
    let mut head = Vec::new();
    fs::File::open(&exe)
        .ok()?
        .take(4 * 1024 * 1024)
        .read_to_end(&mut head)
        .ok()?;
    if !head.starts_with(b"MZ") {
        return None;
    }
    let inno = name.len() == 12
        && name.to_ascii_lowercase().starts_with("unins")
        && name.as_bytes()[5..8].iter().all(u8::is_ascii_digit)
        && exe.with_extension("dat").is_file();
    let nsis = nsis_stub(&head);
    let (name, args) = bundle
        .or_else(|| browser_plan(app, &exe, &args, nsis))
        .or_else(|| flags(name, &args, declared, inno, nsis))?;
    Some(Method {
        name,
        exe,
        args,
        stamp,
        machine: !app.user && machine_path,
    })
}

#[cfg(windows)]
fn msi_matches(app: &Product, product: &str) -> bool {
    use windows_sys::Win32::System::ApplicationInstallationAndServicing::{
        MsiGetProductInfoW, MsiQueryProductStateW, INSTALLPROPERTY_INSTALLEDPRODUCTNAME,
        INSTALLSTATE_DEFAULT,
    };
    if !product_code(product) {
        return false;
    }
    let id: Vec<_> = product.encode_utf16().chain([0]).collect();
    if unsafe { MsiQueryProductStateW(id.as_ptr()) } != INSTALLSTATE_DEFAULT {
        return false;
    }
    let mut name = [0u16; 1024];
    let mut len = name.len() as u32;
    let status = unsafe {
        MsiGetProductInfoW(
            id.as_ptr(),
            INSTALLPROPERTY_INSTALLEDPRODUCTNAME,
            name.as_mut_ptr(),
            &mut len,
        )
    };
    status == 0
        && (len as usize) < name.len()
        && String::from_utf16(&name[..len as usize]).is_ok_and(|s| super::eq(s.trim(), &app.name))
}
#[cfg(windows)]
pub(super) fn resolve(app: &Product) -> Option<Method> {
    if !app.block.is_empty() || super::eq(&app.name, "CleanMyWindows") {
        return None;
    }
    if let Some(code) = &app.msi {
        if !msi_matches(app, code) {
            return None;
        }
        let exe = crate::native::system_dir()?.join("msiexec.exe");
        return Some(Method {
            name: "MSI",
            args: msi_arguments(code)?,
            stamp: signature(&exe)?,
            exe,
            machine: !app.user,
        });
    }
    executable(app, &app.quiet, true).or_else(|| executable(app, &app.command, false))
}

#[cfg(not(windows))]
pub(super) fn resolve(_: &Product) -> Option<Method> {
    None
}

#[cfg(windows)]
pub(super) fn launch(app: &Product, method: &Method) -> Result<bool, String> {
    use std::{
        os::windows::process::CommandExt,
        process::{Command, Stdio},
        time::{Duration, Instant},
    };
    if resolve(app).as_ref() != Some(method) {
        return Err(CHANGED.into());
    }
    if matches!(method.name, "Chrome" | "Firefox") {
        let image = if method.name == "Chrome" {
            "chrome.exe"
        } else {
            "firefox.exe"
        };
        if crate::cleanup::running().is_none_or(|list| list.contains(image)) {
            return Err("Закройте браузер и повторите удаление. Ничего не изменено.".into());
        }
        let input =
            serde_json::to_vec(&serde_json::json!({"path":&method.exe})).map_err(|_| CHANGED)?;
        let proof =
            crate::native::query_input(include_str!("../software/vendor.ps1"), 30, Some(input))
                .map_err(|_| CHANGED)?;
        let allowed = match method.name {
            "Chrome" => proof["publisher"] == "Google LLC",
            "Firefox" => matches!(
                proof["publisher"].as_str(),
                Some("Mozilla Corporation" | "Mozilla")
            ),
            _ => false,
        };
        if !allowed || proof["valid"] != true || signature(&method.exe) != Some(method.stamp) {
            return Err("Windows не подтвердила подпись издателя. Программа не запущена.".into());
        }
    }
    // MSI /qn cannot display its own elevation dialog. Request consent for
    // this machine product only, before handing Windows Installer the GUID.
    if method.machine && matches!(method.name, "MSI" | "Chrome" | "Firefox") {
        return with_consent(method);
    }
    let mut cmd = Command::new(&method.exe);
    cmd.current_dir(method.exe.parent().ok_or(FAILED)?)
        .args(&method.args)
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) if e.raw_os_error() == Some(740) && method.machine => return with_consent(method),
        Err(e) if e.raw_os_error() == Some(740) => {
            return Err(
                "Для удаления нужны права администратора. Связанные данные сохранены.".into(),
            )
        }
        Err(_) => return Err(FAILED.into()),
    };
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait().map_err(|_| FAILED)? {
            return result(method.name, status.code().unwrap_or(-1));
        }
        if start.elapsed() > Duration::from_secs(600) {
            return Err("Нет ответа от программы. Связанные данные сохранены.".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

// Only the already verified machine registration may request consent. The
// WebView cannot submit an executable, switches, an elevation flag, or paths.
#[cfg(windows)]
fn with_consent(method: &Method) -> Result<bool, String> {
    if !method.machine
        || method
            .args
            .iter()
            .any(|a| a.chars().any(char::is_whitespace))
        || signature(&method.exe) != Some(method.stamp)
    {
        return Err(CHANGED.into());
    }
    match crate::native::consent(&method.exe, &method.args.join(" "), 600_000) {
        Ok(code) => result(method.name, code),
        Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {
            Err("Нет ответа от программы. Связанные данные сохранены.".into())
        }
        Err(_) => Err(FAILED.into()),
    }
}

#[cfg(any(test, windows))]
fn result(method: &str, code: i32) -> Result<bool, String> {
    match (method, code) {
        ("Chrome", 19) => Ok(false),
        ("Chrome", 29) => Ok(true),
        _ => outcome(code),
    }
}
#[cfg(any(test, windows))]
fn outcome(code: i32) -> Result<bool, String> {
    match code {
        0 => Ok(false),
        3010 | 1641 => Ok(true),
        1602 | 1223 => Err("Удаление отменено. Связанные данные сохранены.".into()),
        1618 => Err("Другая установка ещё не завершена. Повторите позже.".into()),
        _ => Err(format!(
            "Деинсталлятор не завершил удаление (код {code}). Данные сохранены."
        )),
    }
}

#[cfg(not(windows))]
pub(super) fn launch(_: &Product, _: &Method) -> Result<bool, String> {
    Err(UNSUPPORTED.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_successful_uninstall_can_begin_reconciliation() {
        assert_eq!(outcome(0), Ok(false));
        for n in [1641, 3010] {
            assert_eq!(outcome(n), Ok(true));
        }
        for n in [1223, 1602, 1618, 1603, 1, -1] {
            assert!(outcome(n).is_err());
        }
    }
    #[test]
    fn known_formats_are_quiet_and_do_not_request_reboot() {
        let code = "{FF600179-5570-4050-A057-0644D089CB68}";
        assert_eq!(
            msi_arguments(code).unwrap(),
            ["/x", code, "/qn", "/norestart"]
        );
        assert!(msi_arguments(&format!("{code} bad")).is_none());
        assert_eq!(
            flags("unins001.exe", &[], false, true, false).unwrap().1,
            ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]
        );
        assert_eq!(
            flags("Uninstall Example.exe", &[], false, false, true)
                .unwrap()
                .1,
            ["/S"]
        );
        assert!(nsis_stub(b"MZxx\xef\xbe\xad\xdeNullsoftInst"));
        assert!(!nsis_stub(b"MZ Nullsoft"));
        assert_eq!(
            flags("Update.exe", &["--uninstall".into()], false, false, false)
                .unwrap()
                .1,
            ["--uninstall", "-s"]
        );
        assert!(flags("uninstall.exe", &["/quiet".into()], true, false, false).is_some());
        assert!(flags("uninstall.exe", &["/quiet".into()], false, false, false).is_some());
        assert!(flags("uninstall.exe", &["/S".into()], false, false, false).is_none());
        assert!(flags(
            "uninstall.exe",
            &["/quiet".into(), "/install".into()],
            false,
            false,
            false
        )
        .is_none());
    }
    #[test]
    fn browser_uninstall_is_bound_to_vendor_scope_and_wont_delete_profiles() {
        let app = Product {
            name: "Google Chrome".into(),
            publisher: "Google LLC".into(),
            version: "144.0.1234.1".into(),
            ..Default::default()
        };
        let mut args = vec!["--uninstall".to_string()];
        assert!(chrome_args(&app, &args).is_none());
        args.push("--system-level".into());
        assert_eq!(
            chrome_args(&app, &args).unwrap(),
            ["--uninstall", "--force-uninstall", "--system-level"]
        );
        args.push("--delete-profile".into());
        assert!(chrome_args(&app, &args).is_none());
        assert_eq!(result("Chrome", 19), Ok(false));
        assert_eq!(result("Chrome", 29), Ok(true));
        assert!(result("NSIS", 19).is_err());
    }
    #[test]
    fn no_interactive_or_unrelated_program_fallback() {
        for n in ["cmd.exe", "rundll32.exe", "update.exe", "other.exe"] {
            assert!(flags(n, &["/quiet".into()], true, false, false).is_none());
        }
        assert!(flags("uninstall.exe", &[], false, false, false).is_none());
        assert!(flags(
            "uninstall.exe",
            &["/silent".into(), "/forcerestart".into()],
            true,
            false,
            false
        )
        .is_none());
        assert!(flags("uninstall.exe", &["/s".into()], true, false, true).is_none());
        assert!(flags(
            "uninstall.exe",
            &["/S".into(), "_?=D:\\Other".into()],
            true,
            false,
            true
        )
        .is_none());
    }
}
