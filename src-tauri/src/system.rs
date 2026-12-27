use crate::{busy, Store};
use cleanmywindows::{cloud, shell};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

pub fn review(app: &AppHandle, args: Vec<String>) {
    if args.len() != 3 || args[1] != "--review" {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(request) = shell::incoming(&args).transpose() else {
            return;
        };
        let state = app.state::<Store>();
        if let Ok(mut pending) = state.review_request.lock() {
            *pending = Some(request);
        }
        let _ = app.emit_to("main", "shell-review", ());
    });
}
#[tauri::command]
pub fn shell_request(state: tauri::State<Store>) -> Result<Option<shell::Review>, String> {
    let review = state
        .review_request
        .lock()
        .map_err(|_| busy())?
        .take()
        .transpose()?;
    if let Some(dir) = review.as_ref().and_then(|r| r.source.as_ref()) {
        let mut folders = state.folders.try_lock().map_err(|_| busy())?;
        folders.retain(|d| d.id != dir.id);
        folders.push(dir.refresh()?);
    }
    Ok(review)
}
#[tauri::command]
pub fn shell_menu(
    state: tauri::State<Store>,
    enabled: Option<bool>,
    english: bool,
) -> Result<shell::Menu, String> {
    let _guard = state.integration.try_lock().map_err(|_| busy())?;
    shell::menu(enabled, english)
}
#[tauri::command]
pub async fn pc_ready() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(||{
        let ps=std::env::var_os("SystemRoot").map(std::path::PathBuf::from).is_some_and(|dir|dir.join("System32/WindowsPowerShell/v1.0/powershell.exe").is_file());
        let manager=dirs::data_local_dir().is_some_and(|d|d.join("Microsoft/WindowsApps/winget.exe").try_exists().unwrap_or(false));
        let personal=[dirs::download_dir(),dirs::document_dir(),dirs::desktop_dir(),dirs::audio_dir(),dirs::picture_dir(),dirs::video_dir()].into_iter().flatten().filter(|p|cleanmywindows::protection::local_path(p)&&p.is_dir()).count();
        json!({"powershell":ps,"winget":manager,"cleanmgr":shell::cleanup_tool().is_some(),"onedrive":cloud::accounts::list().iter().any(|a|a.provider=="OneDrive"&&a.available),"personal":personal,"notifications":shell::notifications()})
    }).await.map_err(|e|e.to_string())
}
#[tauri::command]
pub async fn system_cleanup() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(shell::system_cleanup)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn feedback_sound(failed: bool) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            System::Diagnostics::Debug::MessageBeep,
            UI::WindowsAndMessaging::{MB_ICONEXCLAMATION, MB_ICONINFORMATION},
        };
        unsafe {
            MessageBeep(if failed {
                MB_ICONEXCLAMATION
            } else {
                MB_ICONINFORMATION
            });
        }
    }
    #[cfg(not(windows))]
    let _ = failed;
}
#[tauri::command]
pub async fn clear_profile(
    app: AppHandle,
    all: bool,
) -> Result<cleanmywindows::profile::ResultInfo, String> {
    // The following reset is a separately reviewed action. The installer
    // and updater do not wipe personal settings on their own.
    if all {
        super::tray::monitor_configure(app.clone(), Default::default()).await?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _menu = state.integration.try_lock().map_err(|_| busy())?;
        let _hardware = state.hardware.try_lock().map_err(|_| busy())?;
        let _files = state.files.try_lock().map_err(|_| busy())?;
        let _disk = state.disk.try_lock().map_err(|_| busy())?;
        let mut rules = state.protections.try_lock().map_err(|_| busy())?;
        if all {
            if cleanmywindows::startup::login(None)?.registered {
                cleanmywindows::startup::login(Some(false))?;
            }
            let menu = shell::menu(None, false)?;
            if menu.active || menu.partial {
                shell::menu(Some(false), false)?;
            }
            state.online.end_sessions();
            state.advice.enable(false);
        }
        let skipped = state
            .browser
            .try_lock()
            .map_err(|_| busy())?
            .clear_profile(all)?;
        let mut result = cleanmywindows::profile::clear(all)?;
        result.skipped += skipped;
        if all {
            *rules = Default::default();
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
