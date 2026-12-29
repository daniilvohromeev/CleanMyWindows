//! Native operations used without an application window by both front ends.
use serde_json::Value;
use std::path::PathBuf;
use std::process::Command;
use std::{
    io::Read,
    process::Stdio,
    thread,
    time::{Duration, Instant},
};
pub fn vault() -> Result<PathBuf, String> {
    let p = dirs::data_local_dir()
        .ok_or("Профиль недоступен")?
        .join("CleanMyWindows.vault");
    Ok(p)
}
pub fn win(exe: &str) -> Command {
    let cmd = Command::new(
        PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
            .join(exe),
    );
    #[cfg(windows)]
    let cmd = {
        use std::os::windows::process::CommandExt;
        let mut hidden = cmd;
        hidden.creation_flags(0x08000000);
        hidden
    };
    cmd
}
pub fn system_locale() -> Option<String> {
    #[cfg(windows)]
    {
        let mut name = [0u16; 85];
        let len = unsafe {
            windows_sys::Win32::Globalization::GetUserDefaultLocaleName(
                name.as_mut_ptr(),
                name.len() as i32,
            )
        };
        if len > 1 {
            return String::from_utf16(&name[..len as usize - 1]).ok();
        }
    }
    None
}

pub const FAILED: &str = "Не удалось получить данные Windows. Обновите сводку.";
const WAIT: &str = "Время ожидания ответа Windows истекло";
const MAX_OUTPUT: u64 = 8 * 1024 * 1024;

// Only compile-time scripts enter this helper. Limit both elapsed time and
// captured output, including when a WMI provider stops responding.
pub fn query(script: &'static str, seconds: u64) -> Result<Value, String> {
    query_input(script, seconds, None)
}
pub fn query_input(
    script: &'static str,
    seconds: u64,
    input: Option<Vec<u8>>,
) -> Result<Value, String> {
    let mut process = win("System32/WindowsPowerShell/v1.0/powershell.exe")
        .args(["-NonInteractive", "-NoProfile", "-Command", script])
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "PowerShell недоступен")?;
    if let Some(data) = input {
        let mut stdin = process.stdin.take().ok_or(FAILED)?;
        thread::spawn(move || {
            use std::io::Write;
            let _ = stdin.write_all(&data);
        });
    }
    let out = process.stdout.take().ok_or(FAILED)?;
    let (send, recv) = std::sync::mpsc::channel();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let data = out
            .take(MAX_OUTPUT + 1)
            .read_to_end(&mut bytes)
            .ok()
            .filter(|&n| n <= MAX_OUTPUT as usize)
            .map(|_| bytes);
        let _ = send.send(data);
    });
    let started = Instant::now();
    loop {
        match process.try_wait() {
            Ok(Some(s)) if s.success() => break,
            Ok(Some(_)) => return Err(FAILED.into()),
            Ok(None) if started.elapsed() < Duration::from_secs(seconds) => {
                thread::sleep(Duration::from_millis(60))
            }
            _ => {
                let _ = process.kill();
                let _ = process.wait();
                return Err(WAIT.into());
            }
        }
    }
    let bytes = recv
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| WAIT)?
        .ok_or(FAILED)?;
    serde_json::from_slice::<Value>(&bytes)
        .ok()
        .filter(|v| v.is_object())
        .ok_or_else(|| FAILED.into())
}

/// Keep shell and search COM objects on their own STA, including when a
/// command was dispatched on an MTA worker or through the CLI.
#[cfg(windows)]
pub fn apartment<T: Send, F: FnOnce() -> windows::core::Result<T> + Send>(
    f: F,
) -> Result<T, String> {
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }
    std::thread::scope(|s| {
        s.spawn(|| {
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
            let _guard = Apartment;
            f()
        })
        .join()
        .map_err(|_| FAILED)?
        .map_err(|_| FAILED.to_owned())
    })
}

#[cfg(windows)]
pub(crate) fn system_dir() -> Option<PathBuf> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt};
    use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;
    let mut buffer = [0u16; 32768];
    let len = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    (len > 0 && len < buffer.len()).then(|| PathBuf::from(OsString::from_wide(&buffer[..len])))
}

/// Private to native services. Callers must fully determine the executable
/// and parameters before requesting the normal Windows administrator prompt.
#[cfg(windows)]
pub(crate) fn consent(
    exe: &std::path::Path,
    parameters: &str,
    timeout_ms: u32,
) -> std::io::Result<i32> {
    use std::{os::windows::ffi::OsStrExt, ptr::null_mut};
    use windows_sys::Win32::{
        Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED, WAIT_OBJECT_0},
        System::{
            Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
            Threading::{GetExitCodeProcess, WaitForSingleObject},
        },
        UI::{
            Shell::{
                ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS,
                SHELLEXECUTEINFOW,
            },
            WindowsAndMessaging::SW_HIDE,
        },
    };
    let invalid = || std::io::Error::from(std::io::ErrorKind::InvalidInput);
    if !exe.is_absolute()
        || !exe.is_file()
        || parameters.contains('\0')
        || parameters.encode_utf16().count() > 30000
    {
        return Err(invalid());
    }
    let path: Vec<_> = exe.as_os_str().encode_wide().chain([0]).collect();
    let dir: Vec<_> = exe
        .parent()
        .ok_or_else(invalid)?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    let args: Vec<_> = parameters.encode_utf16().chain([0]).collect();
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC | SEE_MASK_NOCLOSEPROCESS | SEE_MASK_FLAG_NO_UI,
        lpVerb: windows_sys::core::w!("runas"),
        lpFile: path.as_ptr(),
        lpParameters: args.as_ptr(),
        lpDirectory: dir.as_ptr(),
        nShow: SW_HIDE,
        ..Default::default()
    };
    // SAFETY: strings stay alive until the call returns. Only a process
    // handle returned by the shell is waited on and closed.
    unsafe {
        let com = CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED as u32);
        let ok = ShellExecuteExW(&mut info) != 0;
        let error = GetLastError();
        if com >= 0 {
            CoUninitialize();
        }
        if !ok || info.hProcess.is_null() {
            return if error == ERROR_CANCELLED {
                Ok(1223)
            } else {
                Err(std::io::Error::from_raw_os_error(error as i32))
            };
        }
        let mut code = 0;
        let done = WaitForSingleObject(info.hProcess, timeout_ms) == WAIT_OBJECT_0
            && GetExitCodeProcess(info.hProcess, &mut code) != 0;
        CloseHandle(info.hProcess);
        if done {
            Ok(code as i32)
        } else {
            Err(std::io::ErrorKind::TimedOut.into())
        }
    }
}
