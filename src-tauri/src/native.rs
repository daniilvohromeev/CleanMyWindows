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
