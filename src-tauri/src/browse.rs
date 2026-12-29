use crate::{busy, maintenance, Store};
use cleanmywindows::{
    browser, cloud,
    locations::{Mode, Page, Session},
    protection::Rules,
    software, startup,
};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
const CHANGED: &str = "Обновите список";
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Target {
    File { id: String },
    Disk { token: String, id: usize },
    Cloud { id: String },
    Resource { index: usize },
    Startup { id: String },
    Background { index: usize },
    App { id: String, version: String },
    Asset { group: String, id: String },
    Studio { id: String },
    Extension,
    FolderPicker,
    CloudPicker,
    ReportPicker,
    ClientPicker,
}
fn reviewed(state: &Store, target: Target, rules: &Rules) -> Result<Session, String> {
    let mut focus = None;
    let dir = match target {
        Target::File { id } => {
            let files = state.files.try_lock().map_err(|_| busy())?;
            let item = files
                .iter()
                .find(|f| f.id == id)
                .ok_or("Повторите проверку")?;
            focus = Some(item.path.clone());
            item.path.parent().ok_or(CHANGED)?.to_owned()
        }
        Target::Disk { token, id } => {
            let disk = state.disk.try_lock().map_err(|_| busy())?;
            let map = disk.as_ref().ok_or("Повторите анализ")?;
            let dir = map.reveal(&token, id)?;
            focus = map.revealed_file(&token, id);
            dir
        }
        Target::Cloud { id } => {
            cloud::accounts::resolve(
                Some(&id),
                &state.cloud_roots.try_lock().map_err(|_| busy())?[..],
            )?
            .root
        }
        Target::Resource { index } => state
            .areas
            .try_lock()
            .map_err(|_| busy())?
            .get(index)
            .ok_or(CHANGED)?
            .path
            .clone(),
        Target::Startup { id } => startup::list()?
            .iter()
            .find(|r| r.id == id)
            .and_then(|r| r.folder())
            .ok_or(CHANGED)?
            .to_owned(),
        Target::Background { index } => state
            .background
            .try_lock()
            .map_err(|_| busy())?
            .folder(index)?
            .to_owned(),
        Target::App { id, version } => software::folder(&id, &version)?,
        Target::Studio { id } => {
            let list = state.studio.try_lock().map_err(|_| busy())?;
            let model = list
                .models
                .iter()
                .find(|m| m.id == id && !rules.covers(&m.path))
                .ok_or(CHANGED)?;
            focus = Some(model.path.clone());
            model.path.parent().ok_or(CHANGED)?.to_owned()
        }
        Target::Extension => browser::extension_dir()?,
        Target::Asset { group, id } => {
            let asset = maintenance::reviewed_asset(state, &group, &id)?;
            let dir = asset.location(rules)?;
            focus = Some(asset.path);
            dir
        }
        Target::FolderPicker => return Session::picker(Mode::Folder, rules),
        Target::CloudPicker => return Session::picker(Mode::Cloud, rules),
        Target::ReportPicker => return Session::picker(Mode::Save, rules),
        Target::ClientPicker => return Session::picker(Mode::Import, rules),
    };
    Session::view(&dir, focus, rules)
}
#[tauri::command]
pub async fn location_open(app: AppHandle, target: Target) -> Result<Page, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.clone();
        let mut current = state.location.try_lock().map_err(|_| busy())?;
        let location = reviewed(&state, target, &rules)?;
        let page = location.page();
        *current = Some(location);
        Ok(page)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn location_step(
    app: AppHandle,
    token: String,
    id: Option<usize>,
) -> Result<Page, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let rules = state.exclusions()?.clone();
        let mut current = state.location.try_lock().map_err(|_| busy())?;
        current
            .as_mut()
            .ok_or(CHANGED)?
            .navigate(&token, id, &rules)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn location_close(state: tauri::State<Store>, token: String) -> Result<(), String> {
    let mut slot = state.location.try_lock().map_err(|_| busy())?;
    if slot.as_ref().is_some_and(|s| s.matches(&token)) {
        *slot = None;
    }
    Ok(())
}
pub fn selected(state: &Store, token: &str, mode: Mode) -> Result<PathBuf, String> {
    let rules = state.exclusions()?.clone();
    let mut slot = state.location.try_lock().map_err(|_| busy())?;
    let path = slot
        .as_ref()
        .ok_or(CHANGED)?
        .selected_dir(token, mode, &rules)?;
    *slot = None;
    Ok(path)
}
#[derive(serde::Deserialize)]
pub struct FileSelection {
    token: String,
    id: usize,
}
pub fn client_file(state: &Store, selection: FileSelection) -> Result<std::fs::File, String> {
    let rules = state.exclusions()?.clone();
    let mut slot = state.location.try_lock().map_err(|_| busy())?;
    let file = slot
        .as_ref()
        .ok_or(CHANGED)?
        .import_file(&selection.token, selection.id, &rules)?;
    *slot = None;
    Ok(file)
}
