// Fixed Windows integration points. Explorer can request a metadata
// review. It cannot supply verbs, launch an executable or approve cleanup.
use crate::{protection::local_path, removal, valid, volumes::Source};
use serde::Serialize;
use std::path::{Path, PathBuf};

const INVALID: &str = "Объект недоступен для проверки в Проводнике";
#[derive(Serialize, Clone)]
pub struct Review {
    pub path: PathBuf,
    pub source: Option<Source>,
    pub size: Option<u64>,
    pub modified: Option<u64>,
    pub product: Option<String>,
    pub publisher: Option<String>,
}
pub fn incoming(args: &[String]) -> Result<Option<Review>, String> {
    let [_, verb, argument] = args else {
        return Ok(None);
    };
    if verb != "--review" {
        return Ok(None);
    }
    let path = Path::new(argument);
    if !local_path(path)
        || argument.contains(['"', '*', '\r', '\n', '\0'])
        || path.parent().is_none()
    {
        return Err(INVALID.into());
    }
    let volume = Source::capture(&crate::volumes::anchor(path)).map_err(|_| INVALID)?;
    if !valid(path) || !path.starts_with(&volume.drive) {
        return Err(INVALID.into());
    }
    let meta = std::fs::symlink_metadata(path).map_err(|_| INVALID)?;
    let dir = meta.is_dir();
    if !dir
        && (!meta.is_file()
            || !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("exe")))
    {
        return Err(INVALID.into());
    }
    let apps = if dir {
        vec![]
    } else {
        removal::inventory().unwrap_or_default()
    };
    let product = removal::product_for(path, &apps);
    Ok(Some(Review {
        path: path.to_path_buf(),
        source: if dir {
            Some(Source::capture(path)?)
        } else {
            None
        },
        size: (!dir).then_some(meta.len()),
        modified: crate::timestamp(meta.modified()),
        product: product.map(|p| p.name.clone()),
        publisher: product
            .filter(|p| !p.publisher.is_empty())
            .map(|p| p.publisher.clone()),
    }))
}
#[derive(Serialize, Default)]
pub struct Menu {
    pub available: bool,
    pub active: bool,
    pub partial: bool,
}
#[cfg(not(windows))]
pub fn menu(_: Option<bool>, _: bool) -> Result<Menu, String> {
    Ok(Menu::default())
}
#[cfg(windows)]
pub fn menu(enable: Option<bool>, english: bool) -> Result<Menu, String> {
    use std::io::ErrorKind;
    use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    use winreg::{
        enums::{KEY_READ, KEY_SET_VALUE},
        HKCU,
    };
    const ERROR: &str = "Не удалось изменить команду Проводника";
    let installed = dirs::data_local_dir()
        .ok_or(ERROR)?
        .join(r"Programs\CleanMyWindows\CleanMyWindows.exe");
    let exe = std::env::current_exe().map_err(|_| ERROR)?;
    if !exe.as_os_str().eq_ignore_ascii_case(installed.as_os_str()) || !valid(&exe) {
        return if enable == Some(true) {
            Err(ERROR.into())
        } else {
            Ok(Menu::default())
        };
    }
    let file = exe.to_str().ok_or(ERROR)?;
    let command = format!(r#""{file}" --review "%1""#);
    let locations = [
        r"Software\Classes\Directory\shell\CleanMyWindows.Review",
        r"Software\Classes\SystemFileAssociations\.exe\shell\CleanMyWindows.Review",
    ];
    let owns = |area: &str| -> Result<bool, String> {
        let key = match HKCU.open_subkey(area) {
            Ok(k) => k,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
            _ => return Err(ERROR.into()),
        };
        let matching = key
            .get_value::<String, _>("CMWOwner")
            .is_ok_and(|v| v == file)
            && key
                .open_subkey("command")
                .and_then(|k| k.get_value::<String, _>(""))
                .is_ok_and(|v| v == command);
        if !matching {
            return Err(ERROR.into());
        }
        Ok(true)
    };
    let initial = [owns(locations[0])?, owns(locations[1])?];
    if let Some(on) = enable {
        for (area, present) in locations.into_iter().zip(initial) {
            if on {
                let (key, _) = HKCU.create_subkey(area).map_err(|_| ERROR)?;
                if !present
                    && (key.enum_values().next().is_some() || key.enum_keys().next().is_some())
                {
                    return Err(ERROR.into());
                }
                let label = if english {
                    "Review in CleanMyWindows"
                } else {
                    "Проверить в CleanMyWindows"
                };
                for (id, value) in [
                    ("CMWOwner", file),
                    ("MUIVerb", label),
                    ("Icon", file),
                    ("MultiSelectModel", "Single"),
                    ("NeverDefault", ""),
                ] {
                    key.set_value(id, &value).map_err(|_| ERROR)?;
                }
                let (sub, _) = key.create_subkey("command").map_err(|_| ERROR)?;
                sub.set_value("", &command).map_err(|_| ERROR)?;
            } else if present && owns(area)? {
                let key = HKCU
                    .open_subkey_with_flags(area, KEY_READ | KEY_SET_VALUE)
                    .map_err(|_| ERROR)?;
                let sub = key
                    .open_subkey_with_flags("command", KEY_SET_VALUE | KEY_READ)
                    .map_err(|_| ERROR)?;
                if sub.get_value::<String, _>("").ok().as_ref() != Some(&command) {
                    return Err(ERROR.into());
                }
                sub.delete_value("").map_err(|_| ERROR)?;
                if sub.enum_values().next().is_none() && sub.enum_keys().next().is_none() {
                    HKCU.delete_subkey(format!(r"{area}\command"))
                        .map_err(|_| ERROR)?;
                }
                drop(sub);
                for name in [
                    "Icon",
                    "MUIVerb",
                    "MultiSelectModel",
                    "NeverDefault",
                    "CMWOwner",
                ] {
                    let _ = key.delete_value(name);
                }
                if key.enum_values().next().is_none() && key.enum_keys().next().is_none() {
                    HKCU.delete_subkey(area).map_err(|_| ERROR)?;
                }
            }
        }
        unsafe {
            SHChangeNotify(
                SHCNE_ASSOCCHANGED as i32,
                SHCNF_IDLIST,
                std::ptr::null(),
                std::ptr::null(),
            )
        }
    }
    let after = [owns(locations[0])?, owns(locations[1])?];
    Ok(Menu {
        available: true,
        active: after.iter().all(|v| *v),
        partial: after[0] != after[1],
    })
}
#[cfg(windows)]
pub fn cleanup_tool() -> Option<PathBuf> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt};
    use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;
    let mut buffer = [0u16; 1024];
    let count = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if count == 0 || count >= buffer.len() {
        return None;
    }
    let path = PathBuf::from(OsString::from_wide(&buffer[..count])).join("cleanmgr.exe");
    path.is_file().then_some(path)
}
#[cfg(not(windows))]
pub fn cleanup_tool() -> Option<PathBuf> {
    None
}
pub fn system_cleanup() -> Result<(), String> {
    const MISSING: &str = "Системная очистка недоступна на этом компьютере";
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::{
            Foundation::{GetLastError, ERROR_CANCELLED},
            UI::{Shell::*, WindowsAndMessaging::SW_SHOWNORMAL},
        };
        let exe = cleanup_tool().ok_or(MISSING)?;
        let wide: Vec<_> = exe.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut params = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            lpVerb: windows_sys::core::w!("runas"),
            lpFile: wide.as_ptr(),
            nShow: SW_SHOWNORMAL,
            ..Default::default()
        };
        if unsafe { ShellExecuteExW(&mut params) } == 0 {
            return Err(if unsafe { GetLastError() } == ERROR_CANCELLED {
                "Запрос прав отменён"
            } else {
                MISSING
            }
            .into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err(MISSING.into())
}
#[cfg(windows)]
pub fn notifications() -> Option<bool> {
    use windows::{
        core::HSTRING,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
        UI::Notifications::{NotificationSetting, ToastNotificationManager},
    };
    unsafe { RoInitialize(RO_INIT_MULTITHREADED).ok()? }
    let result = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(
        "app.cleanmywindows.desktop",
    ))
    .and_then(|n| n.Setting())
    .ok()
    .map(|value| value == NotificationSetting::Enabled);
    unsafe { RoUninitialize() }
    result
}
#[cfg(not(windows))]
pub fn notifications() -> Option<bool> {
    None
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn explorer_only_reviews_one_local_folder_or_exe() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let f = root.join("unknown app.exe");
        std::fs::write(&f, b"not an executable").unwrap();
        let run =
            |p: &Path| incoming(&["program".into(), "--review".into(), p.display().to_string()]);
        assert!(run(&root).unwrap().unwrap().source.is_some());
        let app = run(&f).unwrap().unwrap();
        assert!(app.source.is_none() && app.product.is_none());
        let document = root.join("data.txt");
        std::fs::write(&document, b"file").unwrap();
        assert!(run(&document).is_err());
        assert!(run(Path::new("relative.exe")).is_err());
        assert!(incoming(&[
            "program".into(),
            "--review".into(),
            f.display().to_string(),
            "--delete".into()
        ])
        .unwrap()
        .is_none());
        assert!(f.is_file() && document.is_file())
    }
}
