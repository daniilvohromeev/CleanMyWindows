#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod updates;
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
struct LeftoverScan {
    days: u8,
    files: Vec<remnants::Remnant>,
}
#[derive(Default)]
struct Store {
    files: Mutex<Vec<Item>>,
    stop: AtomicBool,
    review: Mutex<Option<removal::Plan>>,
    disk: Mutex<Option<disk::Tree>>,
    lost: Mutex<LeftoverScan>,
    processes: Mutex<tasks::Monitor>,
}
fn vault() -> Result<PathBuf, String> {
    let p = dirs::data_local_dir()
        .ok_or("Профиль недоступен")?
        .join("CleanMyWindows.vault");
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
        if scope == "cloud" {
            let result = cloud::list(&state.stop, |n, kind| {
                let _ = app.emit("progress", (n, kind));
            })?;
            *current = result.files.clone();
            return Ok(result);
        }
        if scope == "space" {
            return Err("Для карты нужен полный анализ тома".into());
        }
        let selected = roots()
            .into_iter()
            .filter(|Root(k, _)| match scope.as_str() {
                "clean" => matches!(k.as_str(), "temp" | "logs" | "graphics"),
                "privacy" => !personal(k) && !matches!(k.as_str(), "temp" | "logs" | "graphics"),
                "files" => personal(k),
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
        let mut disk = state.disk.try_lock().map_err(|_| busy())?;
        let result = if action == "release" {
            cloud::release(&mut current, &ids)
        } else {
            let base = vault()?;
            match action.as_str() {
                "delete" => change(&base, &roots(), &mut current, &ids, "delete"),
                "restore" | "purge" => change(&base, &roots(), &mut contents(&base), &ids, &action),
                _ => return Err("Неизвестное действие".into()),
            }
        };
        if !result.success.is_empty() {
            *disk = None;
        }
        Ok(result)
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
        let mut info: Value = serde_json::from_slice(&data.stdout)
            .map_err(|_| "Не удалось получить данные Windows. Обновите сводку.".to_string())?;
        let apps = removal::inventory()?;
        remnants::remember(&apps);
        info["apps"] = serde_json::to_value(apps).map_err(|e| e.to_string())?;
        let entries = startup::list()?;
        info["startup"] = serde_json::to_value(
            entries
                .into_iter()
                .filter(|e| e.enabled != Some(false))
                .map(|e| e.name)
                .collect::<Vec<_>>(),
        )
        .map_err(|e| e.to_string())?;
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn launch(target: String, id: Option<String>, app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let error = "Windows не смогла выполнить действие. Проверьте права доступа.";
        let uri = match target.as_str() {
            "apps" => "ms-settings:appsfeatures",
            "updates" => "ms-windows-store://downloadsandupdates",
            "windows" => "ms-settings:windowsupdate",
            "storage" => "ms-settings:storagesense",
            "privacy" => "ms-settings:privacy-general",
            "camera" => "ms-settings:privacy-webcam",
            "microphone" => "ms-settings:privacy-microphone",
            "location" => "ms-settings:privacy-location",
            "onedrive" => {
                let dir = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
                    .into_iter()
                    .filter_map(std::env::var_os)
                    .map(PathBuf::from)
                    .find(|p| p.is_absolute() && p.is_dir())
                    .ok_or("Подключите OneDrive в Windows")?;
                win("explorer.exe").arg(dir).spawn().map_err(|_| error)?;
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
#[tauri::command]
async fn app_review(app: tauri::AppHandle, id: String) -> Result<removal::Preview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut slot = state.review.try_lock().map_err(|_| busy())?;
        let plan = removal::prepare(&id)?;
        let preview = plan.preview();
        *slot = Some(plan);
        Ok(preview)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn uninstall(
    app: tauri::AppHandle,
    token: String,
    ids: HashSet<String>,
    verify: bool,
) -> Result<removal::ResultInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut slot = state.review.try_lock().map_err(|_| busy())?;
        let plan = slot
            .as_mut()
            .filter(|p| p.token == token)
            .ok_or("Откройте список заново")?;
        let result = plan.execute(ids, verify)?;
        if !result.pending {
            if let Ok(mut tree) = state.disk.try_lock() {
                *tree = None;
            }
            *slot = None
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn analyze_disk(app: tauri::AppHandle) -> Result<disk::Page, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut disk = state.disk.try_lock().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        let tree = disk::Tree::scan(&disk::system_root()?, &state.stop, |n, folder| {
            let _ = app.emit("progress", (n, folder));
        })?;
        let result = tree.home();
        *disk = Some(tree);
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn disk_page(
    app: tauri::AppHandle,
    token: String,
    id: usize,
    query: String,
    offset: usize,
) -> Result<disk::Page, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let disk = state.disk.try_lock().map_err(|_| busy())?;
        disk.as_ref()
            .ok_or("Сначала выполните анализ")?
            .page(&token, id, &query, offset)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn disk_prepare_delete(
    app: tauri::AppHandle,
    token: String,
    id: usize,
) -> Result<disk::Confirmation, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut guard = state.disk.try_lock().map_err(|_| busy())?;
        guard
            .as_mut()
            .ok_or("Сначала выполните анализ")?
            .prepare_delete(&token, id)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn disk_delete(
    app: tauri::AppHandle,
    token: String,
    ticket: String,
) -> Result<disk::Deleted, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut files = state.files.try_lock().map_err(|_| busy())?;
        let mut guard = state.disk.try_lock().map_err(|_| busy())?;
        let result = guard
            .as_mut()
            .ok_or("Сначала выполните анализ")?
            .delete(&token, &ticket)?;
        if result.files > 0 || result.folders > 0 {
            files.clear()
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn disk_show(state: tauri::State<Store>, token: String, id: usize) -> Result<(), String> {
    let disk = state.disk.try_lock().map_err(|_| busy())?;
    let path = disk
        .as_ref()
        .ok_or("Повторите анализ")?
        .directory(&token, id)?;
    if !path.is_dir() {
        return Err("Папка недоступна".into());
    }
    win("explorer.exe")
        .arg(path)
        .spawn()
        .map_err(|_| "Не удалось открыть папку")?;
    Ok(())
}
#[tauri::command]
async fn find_remnants(app: tauri::AppHandle, days: u8) -> Result<remnants::Found, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _disk = state.disk.try_lock().map_err(|_| busy())?;
        let mut lost = state.lost.try_lock().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        // A map can predate an install or uninstall. Refresh the lightweight
        // EXE index while leaving the user's open map intact.
        let exes = disk::executable_names(&disk::system_root()?, &state.stop, |n, folder| {
            let _ = app.emit("progress", (n, folder));
        })?;
        let report = remnants::scan(&exes, &state.stop, days)?;
        *lost = LeftoverScan {
            days,
            files: report.files.clone(),
        };
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn delete_remnants(
    app: tauri::AppHandle,
    ids: HashSet<String>,
) -> Result<remnants::Deleted, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut disk = state.disk.try_lock().map_err(|_| busy())?;
        let mut lost = state.lost.try_lock().map_err(|_| busy())?;
        if ids.is_empty() || lost.files.iter().filter(|i| ids.contains(&i.id)).count() != ids.len()
        {
            return Err("Обновите список потеряшек".into());
        }
        state.stop.store(false, Ordering::Relaxed);
        let exes = disk::executable_names(&disk::system_root()?, &state.stop, |n, path| {
            let _ = app.emit("progress", (n, path));
        })?;
        let fresh = remnants::scan(&exes, &state.stop, lost.days)?;
        if state.stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        *disk = None;
        Ok(remnants::delete(&mut lost.files, &ids, fresh))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn startup_list() -> Result<Vec<startup::Entry>, String> {
    tauri::async_runtime::spawn_blocking(startup::list)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn startup_change(id: String, action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || startup::change(&id, &action))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn task_list(app: tauri::AppHandle) -> Result<Vec<tasks::Task>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut m = state.processes.try_lock().map_err(|_| busy())?;
        m.refresh()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn task_close(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || tasks::close(&id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn system_locale() -> Option<String> {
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

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .manage(Store::default())
        .setup(|app| {
            let window = app.get_webview_window("main").ok_or("Нет главного окна")?;
            window.set_min_size(Some(tauri::LogicalSize::new(960.0, 640.0)))?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            analyze,
            system_locale,
            updates::check_update,
            updates::install_update,
            analyze_disk,
            disk_page,
            disk_show,
            disk_prepare_delete,
            disk_delete,
            find_remnants,
            delete_remnants,
            startup_list,
            startup_change,
            task_list,
            task_close,
            stop,
            stored,
            apply,
            system_info,
            app_review,
            uninstall,
            launch
        ])
        .run(tauri::generate_context!())
        .expect("Tauri");
}
