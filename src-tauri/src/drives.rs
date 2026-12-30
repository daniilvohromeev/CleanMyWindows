use super::{busy, diagnostics, Store};
use cleanmywindows::{removable, resources, volumes, Outcome};
use serde_json::{json, Value};
use std::collections::HashSet;
use tauri::{AppHandle, Manager};
#[tauri::command]
pub async fn monitor_volume(app: AppHandle, id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let d = volumes::resolve(&id, &[])?;
        let state = app.state::<Store>();
        let bins = resources::bin(&d);
        let mut cached = state.disk.try_write().ok();
        let data = if let Some(tree) = cached.as_mut().and_then(|v| v.as_mut()) {
            tree.rules(state.exclusions()?.for_scope("space"));
            tree.breakdown(&d)
        } else {
            None
        };
        Ok(json!({"volume":d,"bin":bins,"analysis":data}))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn removable_list(app: AppHandle, id: String) -> Result<removable::Review, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut review = state.external.try_lock().map_err(|_| busy())?;
        let data = removable::Review::inspect(&id, &state.exclusions()?.for_scope("resources"))?;
        *review = data.clone();
        Ok(data)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn removable_delete(
    app: AppHandle,
    source: String,
    ids: HashSet<String>,
) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut review = state.external.try_lock().map_err(|_| busy())?;
        let _files = state.files.try_lock().map_err(|_| busy())?;
        let mut disk = state.disk.try_write().map_err(|_| busy())?;
        let guard = state.exclusions()?;
        let result = review.apply(&source, ids, &guard.for_scope("resources"))?;
        if !result.success.is_empty() {
            *disk = None;
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn removable_eject(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut review = state.external.try_lock().map_err(|_| busy())?;
        let _files = state.files.try_lock().map_err(|_| busy())?;
        let mut disk = state.disk.try_write().map_err(|_| busy())?;
        let _scan = state.lost.try_lock().map_err(|_| busy())?;
        let device = removable::device(&id)?;
        let error = "Это устройство нельзя безопасно извлечь из приложения";
        let letter = device
            .drive
            .to_str()
            .and_then(|d| d.get(..1))
            .ok_or(error)?;
        let query = json!({"letter":letter});
        let answer = diagnostics::query_input(
            include_str!("removable.ps1"),
            20,
            Some(query.to_string().into_bytes()),
        )?;
        let pnp = answer["device"]["id"].as_str().ok_or(error)?;
        let number = answer["device"]["number"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or(error)?;
        removable::eject(&device, pnp, number)?;
        *review = removable::Review::default();
        *disk = None;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
