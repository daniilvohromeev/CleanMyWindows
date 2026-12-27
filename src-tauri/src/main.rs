#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use cleanmywindows::*;
use serde_json::Value;
use std::{
    collections::HashSet,
    path::PathBuf,
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{Emitter, Manager};

#[derive(Default)]
struct Store {
    files: Mutex<Vec<Item>>,
    stop: AtomicBool,
}
fn vault() -> Result<PathBuf, String> {
    let p = dirs::data_local_dir()
        .ok_or("Профиль недоступен")?
        .join("CleanMyWindows.vault");
    std::fs::create_dir_all(&p).map_err(|_| "Не удалось открыть хранилище")?;
    Ok(p)
}
fn busy() -> String {
    "Дождитесь завершения операции".into()
}
#[tauri::command]
async fn analyze(app: tauri::AppHandle, days: u32, scope: String) -> Result<Report, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.files.try_lock().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        let selected = roots()
            .into_iter()
            .filter(|Root(k, _)| match scope.as_str() {
                "clean" => matches!(k.as_str(), "temp" | "logs" | "graphics"),
                "privacy" => !personal(k) && !matches!(k.as_str(), "temp" | "logs" | "graphics"),
                "space" | "files" => personal(k),
                _ => true,
            })
            .collect::<Vec<_>>();
        let report = scan(&selected, days, &state.stop, |n, kind| {
            let _ = app.emit("progress", (n, kind));
        })?;
        *current = report.files.clone();
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn stop(state: tauri::State<Store>) {
    state.stop.store(true, Ordering::Relaxed)
}
#[tauri::command]
async fn stored() -> Result<Vec<Item>, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(contents(&vault()?)))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn apply(
    app: tauri::AppHandle,
    ids: HashSet<String>,
    action: String,
) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.files.try_lock().map_err(|_| busy())?;
        let base = vault()?;
        if action == "stage" {
            Ok(change(&base, &roots(), &mut current, &ids, &action))
        } else {
            Ok(change(&base, &roots(), &mut contents(&base), &ids, &action))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn win(exe: &str) -> Command {
    let mut cmd = Command::new(
        PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
            .join(exe),
    );
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}
#[tauri::command]
async fn system_info() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let data = win("System32/WindowsPowerShell/v1.0/powershell.exe")
            .args([
                "-NonInteractive",
                "-NoProfile",
                "-Command",
                include_str!("system.ps1"),
            ])
            .output()
            .map_err(|_| "PowerShell недоступен")?;
        serde_json::from_slice(&data.stdout)
            .map_err(|_| "Не удалось получить данные Windows. Обновите сводку.".into())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn launch(target: String, id: Option<String>, app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let error = "Windows не смогла выполнить действие. Проверьте права доступа.";
        let uri = match target.as_str() {
            "startup" => "ms-settings:startupapps",
            "apps" => "ms-settings:appsfeatures",
            "updates" => "ms-windows-store://downloadsandupdates",
            "windows" => "ms-settings:windowsupdate",
            "storage" => "ms-settings:storagesense",
            "privacy" => "ms-settings:privacy-general",
            "recycle" => "shell:RecycleBinFolder",
            "task" => {
                win("System32/Taskmgr.exe").spawn().map_err(|_| error)?;
                return Ok(());
            }
            "dns" => {
                return if win("System32/ipconfig.exe")
                    .arg("/flushdns")
                    .status()
                    .map_err(|_| error)?
                    .success()
                {
                    Ok(())
                } else {
                    Err(error.to_string())
                }
            }
            "show" => {
                let state = app.state::<Store>();
                let files = state.files.try_lock().map_err(|_| busy())?;
                let item = files
                    .iter()
                    .find(|i| Some(&i.id) == id.as_ref())
                    .ok_or("Повторите проверку")?;
                let dir = item.path.parent().ok_or(error)?;
                if !dir.is_dir() {
                    return Err("Папка больше не существует".into());
                }
                win("explorer.exe").arg(dir).spawn().map_err(|_| error)?;
                return Ok(());
            }
            _ => return Err("Неизвестная команда".to_string()),
        };
        win("explorer.exe").arg(uri).spawn().map_err(|_| error)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
fn main() {
    tauri::Builder::default()
        .manage(Store::default())
        .invoke_handler(tauri::generate_handler![
            analyze,
            stop,
            stored,
            apply,
            system_info,
            launch
        ])
        .run(tauri::generate_context!())
        .expect("Tauri");
}
