use super::{busy, diagnostics, Store};
use cleanmywindows::{recycle, upkeep, volumes, Outcome};
use std::collections::HashSet;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn upkeep_status() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(|| diagnostics::query(include_str!("upkeep.ps1"), 20))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn upkeep_space(
    app: AppHandle,
    ids: HashSet<String>,
) -> Result<upkeep::Estimate, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let files = state
            .files
            .try_lock()
            .map_err(|_| busy())?
            .iter()
            .filter(|i| ids.contains(&i.id))
            .cloned()
            .collect::<Vec<_>>();
        let protections = state.exclusions()?.clone();
        Ok(upkeep::estimate(&files, &ids, &protections))
    })
    .await
    .map_err(|e| e.to_string())?
}
use cleanmywindows::recycle::shell_items;
#[tauri::command]
pub async fn bin_items(app: AppHandle) -> Result<recycle::Review, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut review = state.recycled.try_lock().map_err(|_| busy())?;
        let mut rows = shell_items(&[])?;
        rows.bind(
            &volumes::list(),
            &state.exclusions()?.for_scope("resources"),
        );
        *review = rows.clone();
        Ok(rows)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn bin_remove(app: AppHandle, ids: HashSet<String>) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut review = state.recycled.try_lock().map_err(|_| busy())?;
        let _lease = cleanmywindows::protection::Rules::edit_guard(
            &cleanmywindows::protection::Rules::config()?,
        )?;
        let protection = state.exclusions()?;
        let selected = review.request(&ids, &protection.for_scope("resources"))?;
        let snapshot = upkeep::Snapshot::capture(selected.iter().map(|r| r.location.as_path()));
        let response = shell_items(&selected)?;
        let mut result = review.confirm(&selected, response.success);
        result.volumes = snapshot.finish();
        if !result.success.is_empty() {
            if let Ok(mut disk) = state.disk.try_lock() {
                *disk = None
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn studio_list(app: AppHandle) -> Result<super::models::studio::Inventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.for_scope("resources");
        let list = super::models::studio::list(&rules);
        *state.studio.try_lock().map_err(|_| busy())? = list.clone();
        Ok(list)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn studio_model(app: AppHandle, id: String, remove: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let guard = state.exclusions()?;
        let rules = guard.for_scope("resources");
        let mut list = state.studio.try_lock().map_err(|_| busy())?;
        if remove {
            super::models::studio::remove(&list.approved(&id, &rules)?, &rules)?;
            list.models.retain(|m| m.id != id);
            if let Ok(mut disk) = state.disk.try_lock() {
                *disk = None;
            }
        } else {
            let file = list
                .models
                .iter()
                .find(|f| f.id == id && !rules.covers(&f.path))
                .ok_or("Обновите список")?;
            let dir = file
                .path
                .parent()
                .filter(|p| p.is_dir())
                .ok_or("Папка недоступна")?;
            super::win("explorer.exe")
                .arg(dir)
                .spawn()
                .map_err(|_| "Не удалось открыть папку")?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn asset_list(
    app: AppHandle,
    kind: String,
    project: Option<String>,
) -> Result<super::library::Inventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        state
            .stop
            .store(false, std::sync::atomic::Ordering::Relaxed);
        let rules =
            state
                .exclusions()?
                .for_scope(if kind == "mail" { "mail" } else { "resources" });
        let result = if let Some(source) = project.filter(|_| kind == "build") {
            super::library::Inventory::project(state.target(&source)?, &rules, &state.stop)?
        } else {
            super::library::Inventory::scan(&kind, &rules, &state.stop)?
        };
        state
            .assets
            .try_lock()
            .map_err(|_| busy())?
            .insert(kind, result.clone());
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
fn reviewed_asset(state: &Store, kind: &str, id: &str) -> Result<super::library::Asset, String> {
    if !matches!(kind, "settings" | "versions" | "backups") {
        return Err("Обновите список".into());
    }
    state
        .assets
        .try_lock()
        .map_err(|_| busy())?
        .get(kind)
        .and_then(|inv| inv.rows.iter().find(|f| f.id == id))
        .cloned()
        .ok_or_else(|| "Обновите список".into())
}
#[tauri::command]
pub async fn asset_folder(app: AppHandle, kind: String, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let asset = reviewed_asset(&state, &kind, &id)?;
        let folder = asset.location(&state.exclusions()?.for_scope("resources"))?;
        super::win("explorer.exe")
            .arg(folder)
            .spawn()
            .map_err(|_| "Не удалось открыть папку")?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn settings_diagnosis(
    app: AppHandle,
    id: String,
) -> Result<super::library::settings::Check, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let asset = reviewed_asset(&state, "settings", &id)?;
        let rules = state.exclusions()?.for_scope("resources");
        state
            .stop
            .store(false, std::sync::atomic::Ordering::Relaxed);
        asset.diagnose(&rules, &state.stop)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn attachment_preview(
    app: AppHandle,
    id: String,
) -> Result<super::media::Preview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.for_scope("mail");
        let list = state.assets.try_lock().map_err(|_| busy())?;
        list.get("mail")
            .ok_or("Обновите список")?
            .preview(&id, &rules)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn clean_build(app: AppHandle, ids: HashSet<String>) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _lease = cleanmywindows::protection::Rules::edit_guard(
            &cleanmywindows::protection::Rules::config()?,
        )?;
        let guard = state.exclusions()?;
        let mut list = state.assets.try_lock().map_err(|_| busy())?;
        let out = list
            .get_mut("build")
            .ok_or("Обновите список")?
            .remove(&ids, &guard.for_scope("resources"))?;
        if !out.success.is_empty() {
            if let Ok(mut disk) = state.disk.try_lock() {
                *disk = None
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn local_profiles() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(|| diagnostics::query(include_str!("profiles.ps1"), 20))
        .await
        .map_err(|e| e.to_string())?
}
