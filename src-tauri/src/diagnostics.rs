use super::{busy, win, Store};
use cleanmywindows::{background, disk, remnants, removal, startup};
use serde_json::Value;
use std::{
    io::Read,
    process::Stdio,
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

const FAILED: &str = "Не удалось получить данные Windows. Обновите сводку.";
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

pub fn readings(app: &AppHandle, state: &Store) -> Result<Value, String> {
    let _permit = state.hardware.try_lock().map_err(|_| busy())?;
    let mut result = query(include_str!("hardware.ps1"), 45)?;
    let opts = app.state::<super::tray::Runtime>().options();
    if let Err(e) =
        cleanmywindows::monitor::history::annotate(&mut result, opts.enabled && opts.sensor_watch)
    {
        result["storageError"] = Value::String(e)
    }
    Ok(result)
}
pub fn accessories(state: &Store) -> Result<Value, String> {
    let _permit = state.peripherals.try_lock().map_err(|_| busy())?;
    query(include_str!("peripherals.ps1"), 30)
}
#[tauri::command]
pub async fn peripherals_info(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || accessories(&app.state::<Store>()))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn clear_readings(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _permit = state.hardware.try_lock().map_err(|_| busy())?;
        cleanmywindows::monitor::history::clear()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn hardware_info(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || readings(&app, &app.state::<Store>()))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn background_items(app: AppHandle) -> Result<background::Inventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut cache = state.background.try_lock().map_err(|_| busy())?;
        let mut data: background::Inventory =
            serde_json::from_value(query(include_str!("background.ps1"), 35)?)
                .map_err(|_| FAILED)?;
        data.bind(
            &removal::inventory().unwrap_or_default(),
            &state.exclusions()?.for_scope("apps"),
        );
        *cache = data.clone();
        Ok(data)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn background_change(
    app: AppHandle,
    ids: Vec<String>,
    enable: bool,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut cache = state.background.try_lock().map_err(|_| busy())?;
        let guard = state.exclusions()?;
        let actions = cache.take_actions(&ids, enable, &guard.for_scope("apps"))?;
        let bytes =
            serde_json::to_vec(&serde_json::json!({"items":actions})).map_err(|_| FAILED)?;
        let result = query_input(
            concat!("$applyReviewed=$true\n", include_str!("background.ps1")),
            60,
            Some(bytes),
        )?;
        Ok(result["results"].clone())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn launch_folder(
    app: AppHandle,
    startup_id: Option<String>,
    background_index: Option<usize>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = match (startup_id, background_index) {
            (Some(id), None) => startup::list()?
                .iter()
                .find(|r| r.id == id)
                .and_then(|r| r.folder())
                .ok_or(FAILED)?
                .to_path_buf(),
            (None, Some(i)) => app
                .state::<Store>()
                .background
                .try_lock()
                .map_err(|_| busy())?
                .folder(i)?
                .to_path_buf(),
            _ => return Err(FAILED.into()),
        };
        win("explorer.exe")
            .arg(folder)
            .spawn()
            .map_err(|_| FAILED)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn disk_growth(
    app: AppHandle,
    token: String,
    save: bool,
) -> Result<disk::history::Growth, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut disk = state.disk.try_lock().map_err(|_| busy())?;
        let tree = disk.as_mut().ok_or("Сначала выполните анализ")?;
        let rules = state.exclusions()?;
        tree.rules(rules.clone());
        tree.growth(&token, save)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn clear_growth(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _permit = state.disk.try_lock().map_err(|_| busy())?;
        disk::history::clear()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn clear_observed(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _permit = state.products.try_lock().map_err(|_| busy())?;
        remnants::forget()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_report(json: String) -> Result<bool, String> {
    if json.len() > 32 * 1024 * 1024
        || !serde_json::from_str::<Value>(&json).is_ok_and(|v| v.is_object())
    {
        return Err("Проверьте содержимое отчёта".into());
    }
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            use std::{fs, io::Write};
            let Some(path) = rfd::FileDialog::new()
                .set_file_name("CleanMyWindows.json")
                .add_filter("JSON", &["json"])
                .save_file()
            else {
                return Ok(false);
            };
            if !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
            {
                return Err("Укажите расширение .json".into());
            }
            let mut out =
                fs::File::create_new(&path).map_err(|_| "Выберите новое имя для отчёта")?;
            out.write_all(json.as_bytes())
                .and_then(|_| out.sync_all())
                .map_err(|_| "Не удалось сохранить отчёт")?;
            Ok(true)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Err("Требуется Windows".into())
}
