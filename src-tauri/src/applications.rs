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
pub async fn app_launch(id: String, version: String) -> Result<(), String> {
    work(move || software::launch(&id, &version)).await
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
pub async fn app_plugins() -> Result<Vec<software::Plugin>, String> {
    work(software::plugins).await
}
#[tauri::command]
pub async fn update_status(app: AppHandle) -> Result<super::windows_update::Catalog, String> {
    work(move || {
        let state = app.state::<Store>();
        let mut current = state.system_updates.try_lock().map_err(|_| busy())?;
        *current = Default::default();
        *current = super::windows_update::Catalog::check()?;
        Ok(current.clone())
    })
    .await
}
#[tauri::command]
pub async fn update_apply(
    app: AppHandle,
    token: String,
    id: String,
    accept: bool,
) -> Result<&'static str, String> {
    work(move || {
        let state = app.state::<Store>();
        let _exclusive = state.servicing.try_lock().map_err(|_| busy())?;
        let mut current = state.system_updates.try_lock().map_err(|_| busy())?;
        let result = current.install(&token, &id, accept)?;
        current.updates.retain(|p| p.id != id);
        Ok(result)
    })
    .await
}
#[tauri::command]
pub async fn store_status(app: AppHandle) -> Result<super::winget::List, String> {
    work(move || {
        let state = app.state::<Store>();
        let mut current = state.store_updates.try_lock().map_err(|_| busy())?;
        *current = Default::default();
        let rules = state.exclusions()?.for_scope("updates");
        *current = super::winget::store_updates(&rules)?;
        Ok(current.clone())
    })
    .await
}
#[tauri::command]
pub async fn store_apply(app: AppHandle, token: String, id: String) -> Result<String, String> {
    work(move || {
        let state = app.state::<Store>();
        let _exclusive = state.products.try_lock().map_err(|_| busy())?;
        let mut current = state.store_updates.try_lock().map_err(|_| busy())?;
        let protection = state.exclusions()?;
        let result = current.install_store(&token, &id, &protection.for_scope("updates"))?;
        current.packages.retain(|r| r.id != id);
        Ok(result)
    })
    .await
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

#[tauri::command]
pub async fn installer_info(
    app: AppHandle,
    ids: std::collections::HashSet<String>,
) -> Result<serde_json::Value, String> {
    work(move || {
        if ids.len() > 200 {
            return Err("Обновите список".into());
        }
        let state = app.state::<Store>();
        let input = {
            let files = state.files.try_lock().map_err(|_| busy())?;
            let rules = state.exclusions()?.for_scope("files");
            let subset = files
                .iter()
                .filter(|f| {
                    ids.contains(&f.id)
                        && super::personal(&f.kind)
                        && !rules.covers(&f.path)
                        && super::snapshot_valid(f)
                        && f.path
                            .extension()
                            .and_then(|s| s.to_str())
                            .is_some_and(|s| {
                                matches!(
                                    s.to_ascii_lowercase().as_str(),
                                    "exe"
                                        | "msi"
                                        | "msix"
                                        | "appx"
                                        | "msixbundle"
                                        | "appxbundle"
                                        | "iso"
                                        | "img"
                                )
                            })
                })
                .map(|f| serde_json::json!({"id":f.id,"path":f.path,"bytes":f.size}))
                .collect::<Vec<_>>();
            if subset.is_empty() {
                return Ok(serde_json::json!({"items":[]}));
            }
            serde_json::to_vec(&subset).map_err(|_| busy())?
        };
        diagnostics::query_input(include_str!("installers.ps1"), 30, Some(input))
    })
    .await
}
