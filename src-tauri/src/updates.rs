// The webview chooses a channel, never a URL, a public key or installer bytes.
use serde::{Deserialize, Serialize};
#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    Stable,
    Preview,
}

#[derive(Serialize)]
pub struct Status {
    version: Option<String>,
    notes: Option<String>,
    published: Option<i64>,
    installed: bool,
}

#[cfg(windows)]
fn installed() -> bool {
    let Some(base) = dirs::data_local_dir() else {
        return false;
    };
    let expected = base.join(r"Programs\CleanMyWindows\CleanMyWindows.exe");
    std::env::current_exe().is_ok_and(|p| p.as_os_str().eq_ignore_ascii_case(expected.as_os_str()))
}

#[cfg(windows)]
async fn lookup(
    app: &tauri::AppHandle,
    channel: Channel,
) -> Result<Option<tauri_plugin_updater::Update>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let branch = match channel {
        Channel::Preview => "preview",
        Channel::Stable => "stable",
    };
    let feed=format!("https://raw.githubusercontent.com/daniilvohromeev/CleanMyWindows/main/updates/{branch}.json");
    let updater = app
        .updater_builder()
        .endpoints(vec![feed.parse().map_err(|_| "update-check")?])
        .map_err(|_| "update-check")?
        .timeout(std::time::Duration::from_secs(15))
        .restart_after_install(false)
        .build()
        .map_err(|_| "update-check")?;
    let Some(mut update) = updater.check().await.map_err(|_| "update-check")? else {
        return Ok(None);
    };
    let url=format!("https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v{}/CleanMyWindows-Setup-x64.exe",update.version);
    if update.download_url.as_str() != url || update.signature.is_empty() {
        return Err("update-invalid".into());
    }
    update.timeout = Some(std::time::Duration::from_secs(120));
    Ok(Some(update))
}
#[tauri::command]
pub async fn check_update(
    app: tauri::AppHandle,
    channel: Channel,
    allow_hidden: bool,
) -> Result<Option<Status>, String> {
    #[cfg(windows)]
    {
        use tauri::Manager;
        // A hidden WebView2 can still report document.visibilityState = visible.
        // Fail closed on window errors before starting a background request.
        if !allow_hidden
            && !app.get_webview_window("main").is_some_and(|window| {
                window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(true)
            })
        {
            return Ok(None);
        }
        let update = lookup(&app, channel).await?;
        Ok(Some(Status {
            notes: update
                .as_ref()
                .and_then(|u| u.body.as_ref())
                .map(|s| s.chars().take(2400).collect()),
            published: update
                .as_ref()
                .and_then(|u| u.date)
                .map(|d| d.unix_timestamp() * 1000),
            version: update.map(|u| u.version),
            installed: installed(),
        }))
    }
    #[cfg(not(windows))]
    {
        let _ = (app, channel, allow_hidden);
        Err("update-platform".into())
    }
}

#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    channel: Channel,
    version: String,
    automatic: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        if automatic && !installed() {
            return Err("update-portable".into());
        }
        let update = lookup(&app, channel).await?.ok_or("update-changed")?;
        if update.version != version {
            return Err("update-changed".into());
        }
        // Tauri verifies the signed version and package before launching NSIS.
        let bytes = update
            .download(|_, _| {}, || {})
            .await
            .map_err(|_| "update-download")?;
        update.install(bytes).map_err(|_| "update-install".into())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, channel, version, automatic);
        Err("update-platform".into())
    }
}
