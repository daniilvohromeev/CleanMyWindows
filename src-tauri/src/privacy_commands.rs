use super::{busy, diagnostics, privacy, Store};
use std::collections::HashSet;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn wifi_profiles() -> Result<privacy::Networks, String> {
    tauri::async_runtime::spawn_blocking(privacy::networks)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn permissions_list() -> Result<privacy::Permissions, String> {
    tauri::async_runtime::spawn_blocking(privacy::permissions)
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
