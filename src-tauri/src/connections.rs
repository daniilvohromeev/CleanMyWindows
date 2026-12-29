use super::Store;
use cleanmywindows::online::{drive, Error, Profile, Provider, Registry, Result};
use tauri::{AppHandle, Manager};

// No work on the WebView thread and no arbitrary HTTP or Shell command IPC.
async fn off_thread<T: Send + 'static>(
    app: AppHandle,
    request: impl FnOnce(&Registry) -> Result<T> + Send + 'static,
) -> Result<T> {
    tauri::async_runtime::spawn_blocking(move || request(&app.state::<Store>().online))
        .await
        .map_err(|_| Error::Unavailable)?
}
#[tauri::command]
pub fn online_profiles(state: tauri::State<Store>) -> Result<Vec<Profile>> {
    state.online.list()
}
#[tauri::command]
pub fn online_cancel(state: tauri::State<Store>, job: String) {
    state.online.cancel(&job)
}
#[tauri::command]
pub fn online_forget(state: tauri::State<Store>, account: String) -> Result<()> {
    state.online.disconnect(&account)
}
#[tauri::command]
pub async fn online_permissions(app: AppHandle, provider: Provider) -> Result<()> {
    off_thread(app, move |r| r.permissions(provider)).await
}
#[tauri::command]
pub async fn online_connect(
    app: AppHandle,
    job: String,
    provider: Provider,
    client_id: String,
    import: Option<super::browse::FileSelection>,
) -> Result<Profile> {
    let source = app.clone();
    off_thread(app, move |r| {
        let file = import
            .map(|pick| super::browse::client_file(&source.state::<Store>(), pick))
            .transpose()
            .map_err(|_| Error::Setup)?;
        r.connect(&job, provider, &client_id, file)
    })
    .await
}
#[tauri::command]
pub async fn online_drive(
    app: AppHandle,
    account: String,
    folder: String,
    more: bool,
) -> Result<drive::Page> {
    off_thread(app, move |r| r.files(&account, &folder, more)).await
}
#[tauri::command]
pub async fn online_match(app: AppHandle, account: String, key: String) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let files = state.files.try_lock().map_err(|_| Error::Busy)?;
        let rules = state
            .exclusions()
            .map_err(|_| Error::Unavailable)?
            .for_scope("cloud");
        state.online.correlate(&account, &key, &files, &rules)
    })
    .await
    .map_err(|_| Error::Unavailable)?
}
#[tauri::command]
pub fn online_review(
    state: tauri::State<Store>,
    account: String,
    key: String,
) -> Result<drive::Review> {
    state.online.drive_review(&account, &key)
}
#[tauri::command]
pub async fn online_trash(
    app: AppHandle,
    account: String,
    ticket: String,
    job: String,
) -> Result<()> {
    off_thread(app, move |r| r.drive_trash(&account, &ticket, &job)).await
}
use cleanmywindows::online::mail;
#[tauri::command]
pub async fn mail_read(
    app: AppHandle,
    account: String,
    job: String,
    more: bool,
) -> Result<mail::Page> {
    off_thread(app, move |r| r.mail_read(&account, &job, more)).await
}
#[tauri::command]
pub async fn mail_preview(
    app: AppHandle,
    account: String,
    key: String,
    job: String,
) -> Result<mail::Preview> {
    off_thread(app, move |r| r.mail_preview(&account, &key, &job)).await
}
#[tauri::command]
pub async fn mail_sizes(
    app: AppHandle,
    account: String,
    keys: Vec<String>,
    job: String,
) -> Result<Vec<mail::Sizes>> {
    off_thread(app, move |r| r.mail_sizes(&account, keys, &job)).await
}
#[tauri::command]
pub async fn mail_subscriptions(app: AppHandle, account: String, key: String) -> Result<()> {
    off_thread(app, move |r| r.mail_subscriptions(&account, &key)).await
}
#[tauri::command]
pub fn mail_review(
    state: tauri::State<Store>,
    account: String,
    keys: Vec<String>,
    action: mail::Action,
) -> Result<mail::Review> {
    state.online.mail_review(&account, keys, action)
}
#[tauri::command]
pub async fn mail_apply(
    app: AppHandle,
    account: String,
    ticket: String,
    job: String,
) -> Result<Vec<mail::Outcome>> {
    off_thread(app, move |r| r.mail_apply(&account, &ticket, &job)).await
}
