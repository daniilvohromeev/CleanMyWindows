use super::{busy, catalog, diagnostics, software, Store};
use tauri::{AppHandle, Manager};

async fn work<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn registered_apps() -> Result<Vec<catalog::Application>, String> {
    work(software::registered).await
}
#[tauri::command]
pub async fn app_observe() -> Result<Vec<String>, String> {
    work(software::current_use).await
}
#[tauri::command]
pub async fn app_open(id: String, version: String, launch: bool) -> Result<(), String> {
    work(move || software::open(&id, &version, launch)).await
}
#[tauri::command]
pub async fn app_measure_start(app: AppHandle) -> Result<String, String> {
    work(move || {
        let state = app.state::<Store>();
        let mut current = state.measurements.try_lock().map_err(|_| busy())?;
        current.start()
    })
    .await
}
#[tauri::command]
pub async fn app_measure(
    app: AppHandle,
    token: String,
    ids: Vec<String>,
) -> Result<Vec<software::Footprint>, String> {
    work(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.for_scope("apps");
        let mut current = state.measurements.try_lock().map_err(|_| busy())?;
        current.measure(&token, ids, &rules)
    })
    .await
}
#[tauri::command]
pub async fn package_remove(app: AppHandle, id: String, version: String) -> Result<(), String> {
    work(move || {
        let state = app.state::<Store>();
        let _exclusive = state.products.try_lock().map_err(|_| busy())?;
        let protection = state.exclusions()?;
        software::remove_package(&id, &version, &protection.for_scope("apps"))?;
        if let Ok(mut disk) = state.disk.try_lock() {
            *disk = None;
        }
        Ok(())
    })
    .await
}
#[tauri::command]
pub async fn app_plugins() -> Result<Vec<software::Plugin>, String> {
    work(software::plugins).await
}
#[tauri::command]
pub async fn update_status() -> Result<serde_json::Value, String> {
    work(|| diagnostics::query(include_str!("update-status.ps1"), 35)).await
}

#[tauri::command]
pub async fn package_details(
    app: AppHandle,
    token: String,
    id: String,
) -> Result<super::winget::Description, String> {
    work(move || {
        let state = app.state::<Store>();
        let list = state.packages.try_lock().map_err(|_| busy())?.clone();
        list.describe(&token, &id)
    })
    .await
}
#[tauri::command]
pub async fn package_alerts(app: AppHandle) -> Result<Vec<super::winget::Package>, String> {
    work(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.for_scope("updates");
        Ok(super::winget::check(&rules)?.packages)
    })
    .await
}
