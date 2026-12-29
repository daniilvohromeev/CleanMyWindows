use super::{busy, diagnostics, privacy, Store};
use std::collections::HashSet;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn wifi_profiles(app: AppHandle) -> Result<privacy::Networks, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.wifi.try_lock().map_err(|_| busy())?;
        *current = privacy::networks()?;
        Ok(current.clone())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn wifi_forget(app: AppHandle, id: String) -> Result<privacy::Networks, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.wifi.try_lock().map_err(|_| busy())?;
        if !current.profiles.iter().any(|r| r.id == id && r.removable) {
            return Err("Обновите список".into());
        }
        *current = privacy::Networks::default();
        *current = privacy::forget(&id)?;
        Ok(current.clone())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn permissions_list(app: AppHandle) -> Result<privacy::Permissions, String> {
    access_review(app, None).await
}
#[tauri::command]
pub async fn permission_change(
    app: AppHandle,
    id: String,
    action: String,
) -> Result<privacy::Permissions, String> {
    access_review(app, Some((id, action))).await
}
async fn access_review(
    app: AppHandle,
    change: Option<(String, String)>,
) -> Result<privacy::Permissions, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.access.try_lock().map_err(|_| busy())?;
        let rules = state.exclusions()?.for_scope("privacy");
        current.refresh(change, &rules)
    })
    .await
    .map_err(|e| e.to_string())?
}
fn pins() -> Option<HashSet<String>> {
    let value = diagnostics::query(include_str!("shell-pins.ps1"), 10).ok()?;
    Some(
        value["paths"]
            .as_array()?
            .iter()
            .filter_map(|s| s.as_str().map(str::to_lowercase))
            .collect(),
    )
}
#[tauri::command]
pub async fn recent_list(app: AppHandle) -> Result<Vec<privacy::Recent>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.for_scope("privacy");
        let rows = privacy::recent(pins().as_ref(), &rules)?;
        *state.recent.try_lock().map_err(|_| busy())? = rows.clone();
        Ok(rows)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn remove_recent(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let checks = pins();
        let protection = state.exclusions()?;
        let mut list = state.recent.try_lock().map_err(|_| busy())?;
        privacy::remove_recent(
            &mut list,
            &id,
            checks.as_ref(),
            &protection.for_scope("privacy"),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}
