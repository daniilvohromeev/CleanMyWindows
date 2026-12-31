#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod applications;
mod browse;
mod connections;
mod diagnostics;
mod drives;
mod maintenance;
mod privacy_commands;
mod screen_commands;
mod system;
mod tray;
mod updates;
use cleanmywindows::{
    native::{vault, win},
    *,
};
use serde_json::Value;
use std::{
    collections::HashSet,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, RwLock,
    },
};
use tauri::{Emitter, Manager};

#[derive(Default)]
struct LeftoverScan {
    days: u8,
    files: Vec<remnants::Remnant>,
}
#[derive(Default)]
struct Store {
    hardware: Mutex<()>,
    servicing: Mutex<()>,
    review_request: Mutex<Option<Result<shell::Review, String>>>,
    integration: Mutex<()>,
    external: Mutex<removable::Review>,
    peripherals: Mutex<()>,
    background: Mutex<background::Inventory>,
    startup: Mutex<()>,
    recent: Mutex<Vec<privacy::Recent>>,
    wifi: Mutex<privacy::Networks>,
    access: Mutex<privacy::AccessReview>,
    browser: Mutex<browser::Bridge>,
    measurements: Mutex<software::Measurements>,
    products: Mutex<()>,
    files: Mutex<Vec<Item>>,
    continuation: Mutex<cleanup::Continuation>,
    roots: Mutex<Vec<Root>>,
    receipts: Mutex<cloud::receipt::Receipts>,
    cloud_roots: Mutex<Vec<cloud::accounts::Account>>,
    online: online::Registry,
    series: Mutex<Vec<Vec<media::Image>>>,
    scanned_cleanup: AtomicBool,
    stop: AtomicBool,
    scan: monitor::scan::Shared,
    review: Mutex<Option<removal::Plan>>,
    disk: RwLock<Option<disk::Tree>>,
    disk_reads: disk::Reads,
    lost: Mutex<LeftoverScan>,
    processes: Mutex<tasks::Monitor>,
    protections: Mutex<protection::Rules>,
    packages: Mutex<winget::List>,
    store_updates: Mutex<winget::List>,
    system_updates: Mutex<windows_update::Catalog>,
    models: Mutex<models::Plan>,
    advice: models::advice::Advice,
    studio: Mutex<models::studio::Inventory>,
    bins: Mutex<Vec<resources::Bin>>,
    recycled: Mutex<recycle::Review>,
    assets: Mutex<std::collections::HashMap<String, library::Inventory>>,
    areas: Mutex<Vec<resources::Area>>,
    folders: Mutex<Vec<volumes::Source>>,
    location: Mutex<Option<locations::Session>>,
    scope: Mutex<Option<volumes::Source>>,
}
impl Store {
    fn target(&self, id: &str) -> Result<volumes::Source, String> {
        let folders = self.folders.try_lock().map_err(|_| busy())?;
        volumes::resolve(id, &folders)
    }

    fn exclusions(&self) -> Result<std::sync::MutexGuard<'_, protection::Rules>, String> {
        let mut guard = self.protections.try_lock().map_err(|_| busy())?;
        *guard = guard.current(&protection::Rules::config()?)?;
        Ok(guard)
    }
}

#[tauri::command]
fn exclusion_list(state: tauri::State<Store>) -> Result<Vec<protection::Rule>, String> {
    Ok(state.exclusions()?.list().to_vec())
}
#[tauri::command]
fn exclusion_add(
    state: tauri::State<Store>,
    path: Option<PathBuf>,
    product: Option<String>,
    session: bool,
    scope: Option<String>,
    paths: Option<Vec<PathBuf>>,
    package: Option<winget::Ignore>,
) -> Result<Vec<protection::Rule>, String> {
    let scope = scope.as_deref().unwrap_or_default();
    let new = match (path, product, paths, package) {
        (Some(p), None, None, None) => vec![protection::Rule::path(&p, session)?.scoped(scope)?],
        (None, None, Some(set), None) if set.len() <= 2048 => set
            .into_iter()
            .map(|p| protection::Rule::path(&p, session)?.scoped(scope))
            .collect::<Result<Vec<_>, _>>()?,
        (None, Some(id), None, None) if matches!(scope, "" | "apps") => vec![removal::inventory()?
            .iter()
            .find(|p| p.id == id)
            .ok_or("Программа не найдена")?
            .exclusion(session)
            .scoped(scope)?],
        (None, None, None, Some(package)) if scope == "updates" => {
            let list = state.packages.try_lock().map_err(|_| busy())?;
            let p = list
                .packages
                .iter()
                .find(|p| {
                    p.id == package.id && package.version.as_ref().is_none_or(|v| v == &p.available)
                })
                .ok_or("Обновите список")?;
            let mut item =
                protection::Rule::app(&p.id, &p.name, vec![], session).scoped("updates")?;
            item.version = package.version;
            vec![item]
        }
        _ => return Err("Обновите список исключений".into()),
    };
    let mut rules = state.exclusions()?;
    rules.add_many(&protection::Rules::config()?, new)?;
    Ok(rules.list().to_vec())
}
#[tauri::command]
fn exclusion_reset(
    state: tauri::State<Store>,
    ids: HashSet<String>,
) -> Result<Vec<protection::Rule>, String> {
    let mut rules = state.exclusions()?;
    rules.reset(&protection::Rules::config()?, &ids)?;
    Ok(rules.list().to_vec())
}
#[tauri::command]
fn exclusion_remove(
    state: tauri::State<Store>,
    id: String,
) -> Result<Vec<protection::Rule>, String> {
    let mut rules = state.exclusions()?;
    rules.remove(&protection::Rules::config()?, &id)?;
    Ok(rules.list().to_vec())
}

fn disk_busy() -> String {
    "Карта диска обновляется. Повторите после обновления.".into()
}
fn busy() -> String {
    "Дождитесь завершения операции".into()
}
#[tauri::command]
fn advice_enable(state: tauri::State<Store>, enabled: bool) {
    state.advice.enable(enabled)
}
#[tauri::command]
async fn advice_models(app: tauri::AppHandle) -> Result<Vec<models::advice::Choice>, String> {
    let state = app.state::<Store>();
    let rules = state.exclusions()?.for_scope("resources");
    if rules.product("", "Ollama") || resources::models_root().is_none_or(|r| rules.intersects(&r))
    {
        return Err(protection::LOCKED.into());
    }
    state.advice.choices().await
}
#[tauri::command]
async fn advice_explain(
    app: tauri::AppHandle,
    key: String,
    digest: String,
    english: bool,
) -> Result<String, String> {
    let state = app.state::<Store>();
    let rules = state.exclusions()?.for_scope("resources");
    if rules.product("", "Ollama") || resources::models_root().is_none_or(|r| rules.intersects(&r))
    {
        return Err(protection::LOCKED.into());
    }
    state.advice.answer(&key, &digest, english).await
}
#[tauri::command]
async fn model_list(app: tauri::AppHandle) -> Result<models::Catalog, String> {
    let state = app.state::<Store>();
    let rules = state.exclusions()?.for_scope("resources");
    let root = resources::models_root().ok_or(protection::LOCKED)?;
    if rules.intersects(&root) || rules.product("", "Ollama") {
        return Err(protection::LOCKED.into());
    }
    let plan = models::list().await?;
    let catalog = tauri::async_runtime::spawn_blocking(move || {
        let layers = models::layers::compare(&root, &plan.models, &rules);
        models::Catalog { plan, layers }
    })
    .await
    .map_err(|e| e.to_string())?;
    *state.models.try_lock().map_err(|_| busy())? = catalog.plan.clone();
    Ok(catalog)
}
#[tauri::command]
async fn model_remove(
    app: tauri::AppHandle,
    token: String,
    digest: String,
    name: String,
) -> Result<(), String> {
    let state = app.state::<Store>();
    let model = {
        let mut plan = state.models.try_lock().map_err(|_| busy())?;
        let entry = plan.approve(&token, &digest, &name)?;
        plan.token.clear();
        entry
    };
    let rules = state.exclusions()?.for_scope("resources");
    models::remove(&model, rules).await?;
    *state.disk.try_write().map_err(|_| busy())? = None;
    Ok(())
}
#[tauri::command]
async fn bin_list(app: tauri::AppHandle) -> Result<Vec<resources::Bin>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut bins = state.bins.try_lock().map_err(|_| busy())?;
        *bins = resources::bins();
        Ok(bins.clone())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn empty_bin(app: tauri::AppHandle, source: String) -> Result<resources::Bin, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut bins = state.bins.try_lock().map_err(|_| busy())?;
        let protection = state.exclusions()?;
        let rules = protection.for_scope("resources");
        let item = bins
            .iter_mut()
            .find(|b| b.source == source)
            .ok_or("Обновите список")?;
        *item = resources::empty(item, &rules)?;
        let result = item.clone();
        if let Ok(mut disk) = state.disk.try_write() {
            *disk = None;
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn inspect_resources(app: tauri::AppHandle) -> Result<Vec<resources::Area>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut cache = state.areas.try_lock().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        *cache = resources::inspect(&state.stop, |n, kind| {
            let _ = app.emit("progress", (n, kind));
        })?;
        Ok(cache.clone())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn package_list(app: tauri::AppHandle) -> Result<winget::List, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut cache = state.packages.try_lock().map_err(|_| busy())?;
        *cache = winget::List::default();
        let protection = state.exclusions()?;
        let rules = protection.for_scope("updates");
        *cache = winget::check(&rules)?;
        Ok(cache.clone())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn upgrade_package(
    app: tauri::AppHandle,
    token: String,
    id: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut cache = state.packages.try_lock().map_err(|_| busy())?;
        let protection = state.exclusions()?;
        let rules = protection.for_scope("updates");
        let result = cache.install(&token, &id, &rules)?;
        cache.packages.retain(|p| p.id != id);
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn app_catalog() -> Result<catalog::Catalog, String> {
    tauri::async_runtime::spawn_blocking(catalog::Catalog::inspect)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn library_change(
    app: tauri::AppHandle,
    add: Option<String>,
    remove: Option<String>,
) -> Result<catalog::Catalog, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut lost = state.lost.try_lock().map_err(|_| busy())?;
        let source = add.as_deref().map(|id| state.target(id)).transpose()?;
        catalog::Library::change(source, remove.as_deref())?;
        lost.files.clear();
        catalog::Catalog::inspect()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn storage_sources() -> Result<Vec<volumes::Source>, String> {
    tauri::async_runtime::spawn_blocking(volumes::list)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn pick_folder(
    app: tauri::AppHandle,
    token: String,
) -> Result<Option<volumes::Source>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = browse::selected(&app.state::<Store>(), &token, locations::Mode::Folder)?;
        let selected = Some(volumes::Source::capture(&path)?);
        if let Some(s) = &selected {
            let state = app.state::<Store>();
            let mut list = state.folders.try_lock().map_err(|_| busy())?;
            list.retain(|p| p.id != s.id);
            list.push(s.clone());
        }
        Ok(selected)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn disk_search(
    app: tauri::AppHandle,
    token: String,
    query: String,
    offset: usize,
) -> Result<disk::ResultPage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let disk = state.disk.try_read().map_err(|_| disk_busy())?;
        let tree = disk.as_ref().ok_or("Сначала выполните анализ")?;
        let rules = state.exclusions()?.for_scope("space");
        tree.find_for(&token, &query, offset, &rules)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn analyze(
    app: tauri::AppHandle,
    days: u32,
    scope: String,
    quick: Option<bool>,
    target: Option<String>,
    disabled: Option<HashSet<String>>,
    previous: Option<usize>,
) -> Result<Report, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.files.try_lock().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        let shared = state
            .scan
            .start(scope == "smart", quick.unwrap_or_default());
        let rules = state.exclusions()?;
        let mut continuation = state.continuation.try_lock().map_err(|_| busy())?;
        let limit = continuation.next(&scope, target.as_deref(), previous)?;
        let mut allowed = state.roots.try_lock().map_err(|_| busy())?;
        if scope == "cloud" {
            let selected = cloud::accounts::resolve(
                target.as_deref(),
                &state.cloud_roots.try_lock().map_err(|_| busy())?[..],
            )?;
            let result = cloud::list(
                selected,
                &state.stop,
                &rules.for_scope("cloud"),
                limit,
                |n, kind| {
                    let _ = app.emit("progress", (n, kind));
                },
            )?;
            allowed.clear();
            *state.scope.try_lock().map_err(|_| busy())? = None;
            state.scanned_cleanup.store(false, Ordering::Relaxed);
            *current = result.files.clone();
            continuation.remember(&scope, &result);
            return Ok(result);
        }
        if !matches!(scope.as_str(), "smart" | "clean" | "privacy" | "files") {
            return Err("Для карты нужен полный анализ тома".into());
        }
        let chosen = match target.filter(|_| scope == "files") {
            Some(id) => Some(state.target(&id)?),
            None => None,
        };
        let quick = scope == "smart" && quick.unwrap_or(false);
        let blocked = disabled.filter(|_| scope == "smart").unwrap_or_default();
        let (roots, report) = cleanup::Request {
            scope: &scope,
            quick,
            days,
            blocked,
            chosen,
            limit,
        }
        .run_reporting(&state.stop, &rules, |n, kind, completed, stages| {
            if let Some(run) = &shared {
                run.progress(n)
            }
            let _ = app.emit_to("main", "progress", (n, kind, completed, stages));
        })?;
        *state.scope.try_lock().map_err(|_| busy())? = report.source.clone();
        *state.series.try_lock().map_err(|_| busy())? = vec![];
        *allowed = roots;
        state.scanned_cleanup.store(
            report
                .coverage
                .iter()
                .any(|r| !personal(&r.kind) && matches!(r.status, "complete" | "partial")),
            Ordering::Relaxed,
        );
        *current = report.files.clone();
        continuation.remember(&scope, &report);
        if let Some(run) = shared {
            run.finish(report.checked)
        }
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn stop(state: tauri::State<Store>) {
    state.stop.store(true, Ordering::Relaxed)
}
#[tauri::command]
async fn stored() -> Result<Vec<Item>, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(contents(&vault()?)))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cloud_receipts(app: tauri::AppHandle, ids: HashSet<String>) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut files = state.files.try_lock().map_err(|_| busy())?;
        let rules = state.exclusions()?.for_scope("cloud");
        let mut receipts = state.receipts.try_lock().map_err(|_| busy())?;
        let result = receipts.check(&mut files, &ids, &rules);
        if !result.success.is_empty() {
            if let Ok(mut disk) = state.disk.try_write() {
                *disk = None
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn apply(
    app: tauri::AppHandle,
    ids: HashSet<String>,
    action: String,
) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut current = state.files.try_lock().map_err(|_| busy())?;
        let mut disk = state.disk.try_write().map_err(|_| busy())?;
        let _lease = protection::Rules::edit_guard(&protection::Rules::config()?)?;
        let rules = state.exclusions()?;
        let source = state.scope.try_lock().map_err(|_| busy())?;
        let action = if action == "photo_delete" {
            media::approve_photos(
                &current,
                &state.series.try_lock().map_err(|_| busy())?[..],
                &ids,
                &rules.for_scope("files"),
            )?;
            String::from("delete")
        } else {
            action
        };
        let roots = if action == "delete" && source.is_some() {
            let s = source.as_ref().unwrap();
            s.writable()?;
            vec![Root("location".into(), s.root.clone())]
        } else if action == "delete" {
            state.roots.try_lock().map_err(|_| busy())?.clone()
        } else if action == "restore" {
            roots()
        } else {
            Vec::new()
        };
        let snapshot = upkeep::Snapshot::capture(
            current
                .iter()
                .filter(|i| ids.contains(&i.id))
                .map(|i| i.path.as_path()),
        );
        let mut result = if action == "release" {
            state.receipts.try_lock().map_err(|_| busy())?.release(
                &mut current,
                &ids,
                &rules.for_scope("cloud"),
            )
        } else {
            let base = vault()?;
            match action.as_str() {
                "delete" => {
                    let mut completed = 0usize;
                    let mut groups = std::collections::BTreeMap::<String, usize>::new();
                    let mut last = std::time::Instant::now();
                    let total = ids.len();
                    change_observed(
                        &base,
                        &roots,
                        &mut current,
                        &ids,
                        "delete",
                        &rules,
                        FileBatch {
                            source: source.as_ref(),
                            observe: |item: &Item, removed: bool| {
                                completed += 1;
                                if removed {
                                    *groups.entry(item.kind.clone()).or_default() += 1;
                                }
                                // Throttle snapshot updates. No paths or file IDs enter these events.
                                if completed == 1
                                    || completed == total
                                    || last.elapsed() >= std::time::Duration::from_millis(55)
                                {
                                    let _ = app.emit_to(
                                        "main",
                                        "apply-progress",
                                        (completed, total, &item.kind, &groups),
                                    );
                                    last = std::time::Instant::now();
                                }
                            },
                        },
                    )
                }
                "restore" | "purge" => {
                    change_with(&base, &roots, &mut contents(&base), &ids, &action, &rules)
                }
                _ => return Err("Неизвестное действие".into()),
            }
        };
        result.volumes = snapshot.finish();
        if let [v] = result.volumes.as_slice() {
            result.before = Some(v.before);
            result.after = Some(v.after);
        }
        if !result.success.is_empty() {
            *disk = None;
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn system_info(app: tauri::AppHandle, observe: Option<bool>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut info = diagnostics::query(include_str!("system.ps1"), 22)?;
        let state = app.state::<Store>();
        let _products = state.products.try_lock().map_err(|_| busy())?;
        let apps = removal::inventory()?;
        if observe.unwrap_or(false) {
            remnants::remember(&apps);
        }
        info["apps"] = serde_json::to_value(apps).map_err(|e| e.to_string())?;
        let entries = startup::list()?;
        info["broken"] = serde_json::to_value(
            entries
                .iter()
                .filter(|e| e.broken && e.editable)
                .map(|e| &e.id)
                .collect::<Vec<_>>(),
        )
        .map_err(|e| e.to_string())?;
        info["startup"] = serde_json::to_value(
            entries
                .into_iter()
                .filter(|e| e.enabled != Some(false))
                .map(|e| e.name)
                .collect::<Vec<_>>(),
        )
        .map_err(|e| e.to_string())?;
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn flush_dns() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let error = "Windows не смогла выполнить действие. Проверьте права доступа.";
        if win("System32/ipconfig.exe")
            .arg("/flushdns")
            .status()
            .map_err(|_| error)?
            .success()
        {
            Ok(())
        } else {
            Err(error.to_owned())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn app_review(
    app: tauri::AppHandle,
    id: String,
    package_version: Option<String>,
) -> Result<removal::Preview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut slot = state.review.try_lock().map_err(|_| busy())?;
        let plan = match package_version {
            Some(version) => removal::prepare_package(&id, &version)?,
            None => removal::prepare(&id)?,
        };
        {
            let protection = state.exclusions()?;
            let rules = protection.for_scope("apps");
            plan.check(&rules)?;
        }
        let preview = plan.preview();
        *slot = Some(plan);
        Ok(preview)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn uninstall(
    app: tauri::AppHandle,
    token: String,
    ids: HashSet<String>,
    verify: bool,
) -> Result<removal::ResultInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut slot = state.review.try_lock().map_err(|_| busy())?;
        let plan = slot
            .as_mut()
            .filter(|p| p.token == token)
            .ok_or("Откройте список заново")?;
        let _exclusive = state.products.try_lock().map_err(|_| busy())?;
        let _lease = protection::Rules::edit_guard(&protection::Rules::config()?)?;
        let protection = state.exclusions()?;
        let rules = protection.for_scope("apps");
        plan.check(&rules)?;
        let result = plan.execute(ids, verify)?;
        if !result.pending {
            if let Ok(mut tree) = state.disk.try_write() {
                *tree = None;
            }
            *slot = None
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn analyze_disk(
    app: tauri::AppHandle,
    target: Option<String>,
    resume: Option<(String, usize)>,
) -> Result<disk::Page, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut disk = state.disk.try_write().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        let source = match target {
            Some(id) => state.target(&id)?,
            None => volumes::Source::capture(&disk::system_root()?)?,
        };
        let mut tree = disk::Tree::scan(&source.root, &state.stop, |n, folder| {
            let _ = app.emit("progress", (n, folder));
        })?;
        tree.bind(source)?;
        tree.rules(state.exclusions()?.for_scope("space"));
        let mut result = tree.home();
        if let (Some((token, view)), Some(old)) = (resume, disk.as_ref()) {
            result.resume = tree.resume_from(old, &token, view);
        }
        *disk = Some(tree);
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn disk_page(
    app: tauri::AppHandle,
    token: String,
    id: usize,
    query: String,
    offset: usize,
) -> Result<disk::Page, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let disk = state.disk.try_read().map_err(|_| disk_busy())?;
        let tree = disk.as_ref().ok_or("Сначала выполните анализ")?;
        let rules = state.exclusions()?.for_scope("space");
        tree.attached()?;
        tree.page_for(&token, id, &query, offset, &rules)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cloud_sources(app: tauri::AppHandle) -> Result<Vec<cloud::accounts::Account>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut list = cloud::accounts::list();
        list.extend_from_slice(
            &app.state::<Store>()
                .cloud_roots
                .try_lock()
                .map_err(|_| busy())?[..],
        );
        Ok(list)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cloud_pick(
    app: tauri::AppHandle,
    token: String,
    mode: String,
) -> Result<Option<cloud::accounts::Account>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = browse::selected(&app.state::<Store>(), &token, locations::Mode::Cloud)?;
        let chosen = Some(cloud::accounts::pick(&mode, path)?);
        if let Some(selected) = &chosen {
            let state = app.state::<Store>();
            let mut list = state.cloud_roots.try_lock().map_err(|_| busy())?;
            list.retain(|a| a.id != selected.id);
            list.push(selected.clone());
        }
        Ok(chosen)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cloud_preview(app: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let item = state
            .files
            .try_lock()
            .map_err(|_| busy())?
            .iter()
            .find(|f| f.id == id && f.kind == "cloud")
            .cloned()
            .ok_or("Предпросмотр недоступен")?;
        let rules = state.exclusions()?.for_scope("cloud");
        Ok(cloud::receipt::local_preview(&item, &rules))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn preview_file(
    app: tauri::AppHandle,
    id: String,
    token: Option<String>,
    thumb: bool,
) -> Result<media::Preview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let protection = state.exclusions()?;
        let rules = protection.for_scope(if token.is_some() { "space" } else { "files" });
        let (path, size, modified) = if let Some(token) = token {
            let guard = state.disk.try_read().map_err(|_| disk_busy())?;
            let tree = guard.as_ref().ok_or("Сначала выполните анализ")?;
            tree.file_snapshot(&token, id.parse().map_err(|_| "Предпросмотр недоступен")?)?
        } else {
            let files = state.files.try_lock().map_err(|_| busy())?;
            let file = files
                .iter()
                .find(|f| f.id == id && f.kind != "cloud")
                .ok_or("Предпросмотр недоступен")?;
            if protection.covers_kind(&file.kind, &file.path) {
                return Err(protection::LOCKED.into());
            }
            if let Some(s) = state.scope.try_lock().map_err(|_| busy())?.as_ref() {
                s.refresh()?;
            }
            (file.path.clone(), file.size, file.modified)
        };
        if rules.covers(&path) {
            return Err(protection::LOCKED.into());
        }
        media::preview(&path, size, modified, thumb)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn compare_photos(
    app: tauri::AppHandle,
    previous: Option<usize>,
) -> Result<media::Comparison, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let files = state.files.try_lock().map_err(|_| busy())?;
        if let Some(s) = state.scope.try_lock().map_err(|_| busy())?.as_ref() {
            s.refresh()?;
        }
        let protection = state.exclusions()?;
        let rules = protection.for_scope("files");
        state.stop.store(false, Ordering::Relaxed);
        let result = media::compare_batch(
            &files,
            &rules,
            &state.stop,
            previous.unwrap_or(0),
            |n, kind| {
                let _ = app.emit("progress", (n, kind));
            },
        )?;
        *state.series.try_lock().map_err(|_| busy())? = result.groups.clone();
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn disk_begin_read(state: tauri::State<Store>) -> u32 {
    state.disk_reads.begin()
}

#[tauri::command]
fn disk_cancel_read(state: tauri::State<Store>, request: u32) {
    state.disk_reads.cancel(request);
}

fn disk_progress(channel: tauri::ipc::Channel<disk::Progress>) -> impl FnMut(disk::Progress) {
    disk::throttle(move |event| {
        let _ = channel.send(event);
    })
}

#[tauri::command]
async fn disk_prepare_delete(
    app: tauri::AppHandle,
    token: String,
    ids: Vec<usize>,
    view: Option<usize>,
    request: u32,
    progress: tauri::ipc::Channel<disk::Progress>,
) -> Result<disk::Confirmation, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let job = state.disk_reads.claim(request)?;
        let rules = state.exclusions()?.for_scope("space");
        disk::review_selection(
            &state.disk,
            &token,
            &ids,
            view,
            &rules,
            job,
            disk_progress(progress),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn disk_delete(
    app: tauri::AppHandle,
    token: String,
    ticket: String,
    progress: tauri::ipc::Channel<disk::Progress>,
) -> Result<disk::Deleted, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        // Allow a cancelled read to return from its last OS call before
        // writing. Never wait here with the files or exclusions lock held.
        let mut guard = state.disk.write().map_err(|_| disk_busy())?;
        let tree = guard.as_mut().ok_or("Сначала выполните анализ")?;
        let mut files = state.files.try_lock().map_err(|_| busy())?;
        let protection = state.exclusions()?;
        tree.rules(protection.for_scope("space"));
        let result = tree.delete_with_progress(&token, &ticket, disk_progress(progress))?;
        if result.files > 0 || result.folders > 0 {
            state.scanned_cleanup.store(false, Ordering::Relaxed);
            files.clear()
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn disk_usage(
    app: tauri::AppHandle,
    token: String,
    ids: Vec<usize>,
    request: u32,
    cleanup: bool,
) -> Result<disk::Space, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let job = state.disk_reads.claim(request)?;
        let map = state.disk.try_read().map_err(|_| disk_busy())?;
        let tree = map.as_ref().ok_or("Сначала выполните анализ")?;
        let rules = state.exclusions()?.clone();
        let files = if cleanup && state.scanned_cleanup.load(Ordering::Relaxed) {
            Some(state.files.try_lock().map_err(|_| busy())?)
        } else {
            None
        };
        let candidates = files.as_ref().map(|f| f.as_slice());
        tree.usage_for(
            &token,
            &ids,
            candidates,
            &rules,
            &rules.for_scope("space"),
            &job,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn disk_level(
    app: tauri::AppHandle,
    token: String,
    id: usize,
    query: String,
) -> Result<disk::Level, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let map = state.disk.try_read().map_err(|_| disk_busy())?;
        let tree = map.as_ref().ok_or("Сначала выполните анализ")?;
        let rules = state.exclusions()?.for_scope("space");
        tree.level_for(&token, id, &query, &rules)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn find_remnants(app: tauri::AppHandle, days: u8) -> Result<remnants::Found, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _disk = state.disk.try_write().map_err(|_| busy())?;
        let mut lost = state.lost.try_lock().map_err(|_| busy())?;
        state.stop.store(false, Ordering::Relaxed);
        // A map can predate an install or uninstall. Refresh the lightweight
        // EXE index while leaving the user's open map intact.
        let (exes, catalog) = catalog::verify_executables(&state.stop, |n, folder| {
            let _ = app.emit("progress", (n, folder));
        })?;
        let mut report = remnants::scan(&exes, &state.stop, days, catalog)?;
        {
            let protection = state.exclusions()?;
            let rules = protection.for_scope("lost");
            report.protect(&rules);
        }
        *lost = LeftoverScan {
            days,
            files: report.files.clone(),
        };
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn delete_remnants(
    app: tauri::AppHandle,
    ids: HashSet<String>,
) -> Result<remnants::Deleted, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut disk = state.disk.try_write().map_err(|_| busy())?;
        let mut lost = state.lost.try_lock().map_err(|_| busy())?;
        if ids.is_empty() || lost.files.iter().filter(|i| ids.contains(&i.id)).count() != ids.len()
        {
            return Err("Обновите список потеряшек".into());
        }
        state.stop.store(false, Ordering::Relaxed);
        let (exes, catalog) = catalog::verify_executables(&state.stop, |n, path| {
            let _ = app.emit("progress", (n, path));
        })?;
        let mut fresh = remnants::scan(&exes, &state.stop, lost.days, catalog)?;
        let protection = state.exclusions()?;
        let rules = protection.for_scope("lost");
        fresh.protect(&rules);
        if state.stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        *disk = None;
        Ok(remnants::delete(&mut lost.files, &ids, fresh))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn startup_list(app: tauri::AppHandle) -> Result<Vec<startup::Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut entries = startup::list()?;
        let rules = app.state::<Store>().exclusions()?.for_scope("apps");
        for e in &mut entries {
            e.check(&rules);
        }
        Ok(entries)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn startup_change(app: tauri::AppHandle, id: String, action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let _lock = state.startup.try_lock().map_err(|_| busy())?;
        let guard = state.exclusions()?;
        let mut entry = startup::list()?
            .into_iter()
            .find(|e| e.id == id)
            .ok_or("Запись изменилась. Обновите список.")?;
        entry.check(&guard.for_scope("apps"));
        if !entry.editable {
            return Err("Системная запись доступна только для просмотра".into());
        }
        startup::change(&id, &action)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn task_list(app: tauri::AppHandle) -> Result<Vec<tasks::Task>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Store>();
        let mut m = state.processes.try_lock().map_err(|_| busy())?;
        m.refresh()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn task_close(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || tasks::close(&id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn system_locale() -> Option<String> {
    native::system_locale()
}

fn restricted(
    handler: impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Sync + Send + 'static,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Sync + Send + 'static {
    move |invoke| {
        let webview = invoke.message.webview();
        let command = invoke.message.command();
        let allowed = match webview.label() {
            "main" => true,
            "monitor" => matches!(
                command,
                "system_locale"
                    | "monitor_open"
                    | "monitor_sample"
                    | "monitor_quick"
                    | "monitor_scan"
                    | "monitor_consumers"
                    | "monitor_volume"
                    | "storage_sources"
            ),
            name if name.starts_with("screen-") => {
                matches!(command, "display_ready" | "display_end" | "system_locale")
            }
            _ => false,
        };
        if !allowed {
            invoke.resolver.reject("Access denied");
            return true;
        }
        handler(invoke)
    }
}
#[tauri::command]
fn support_link(topic: String, version: Option<String>) -> Result<(), String> {
    let error = "Не удалось открыть страницу проекта";
    let path = match topic.as_str() {
        "release" => {
            let v = version.ok_or(error)?;
            if v.len() > 64
                || !v.as_bytes().first().is_some_and(u8::is_ascii_digit)
                || !v
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b".-+".contains(&c))
                || v.contains("..")
            {
                return Err(error.into());
            }
            format!("releases/tag/v{v}")
        }
        "bug" => String::from("issues/new?template=02-bug.yml"),
        "leftovers" => String::from("issues/new?template=01-leftovers.yml"),
        "idea" => String::from("issues/new?template=03-feature.yml"),
        "private" => String::from("security/advisories/new"),
        "guide" => String::from("blob/main/docs/GUIDE.ru.md"),
        "guide_en" => String::from("blob/main/README.en.md"),
        "online" => String::from("blob/main/docs/ONLINE.md"),
        "browser" => String::from("blob/main/docs/BROWSER-CARE.md"),
        "project" => String::new(),
        _ => return Err(error.into()),
    };
    online::project_link(&path).map_err(|_| error.to_owned())
}
#[tauri::command]
fn browser_link(state: tauri::State<Store>, operation: String) -> Result<browser::Status, String> {
    state
        .browser
        .try_lock()
        .map_err(|_| busy())?
        .configure(&operation)
}
// Tauri's configured dimensions are the canonical logical sizes. If the
// desktop cannot contain the minimum, scale the entire main webview rather
// than hiding the bottom of the navigation rail. Leave the tray alone.
fn fit_main(
    window: &tauri::WebviewWindow,
    last: &mut Option<window_size::Frame>,
) -> tauri::Result<()> {
    let Some(display) = window.current_monitor()? else {
        return Ok(());
    };
    let Some(config) = window
        .config()
        .app
        .windows
        .iter()
        .find(|c| c.label == window.label())
    else {
        return Ok(());
    };
    let (Some(width), Some(height)) = (config.min_width, config.min_height) else {
        return Ok(());
    };
    let area = display.work_area();
    let work = (area.size.width, area.size.height);
    let Some(frame) = window_size::fit(
        (width, height),
        (config.width, config.height),
        work,
        display.scale_factor(),
    ) else {
        return Ok(());
    };
    if *last == Some(frame) {
        return Ok(());
    }
    let first = last.is_none();
    if last.map_or(1.0, |f| f.zoom) != frame.zoom {
        window.set_zoom(frame.zoom)?;
    }
    if frame.zoom < 1.0 || last.is_some_and(|f| f.zoom < 1.0) {
        window.set_min_size(Some(tauri::PhysicalSize::new(
            frame.minimum.0,
            frame.minimum.1,
        )))?;
    }
    let current = window.inner_size()?;
    let size = if first {
        frame.preferred
    } else {
        (
            current.width.clamp(frame.minimum.0, work.0),
            current.height.clamp(frame.minimum.1, work.1),
        )
    };
    if size != (current.width, current.height) && !window.is_maximized()? {
        window.set_size(tauri::PhysicalSize::new(size.0, size.1))?;
        if first {
            window.set_position(tauri::PhysicalPosition::new(
                area.position.x + ((work.0 - size.0) / 2) as i32,
                area.position.y + ((work.1 - size.1) / 2) as i32,
            ))?;
        }
    }
    *last = Some(frame);
    Ok(())
}

fn main() {
    if browser::native_request() {
        return;
    }
    let login = std::env::args_os()
        .skip(1)
        .eq([std::ffi::OsString::from("--tray")])
        && startup::login(None).is_ok_and(|s| s.enabled);
    let mut context = tauri::generate_context!();
    if login {
        if let Some(window) = context
            .config_mut()
            .app
            .windows
            .iter_mut()
            .find(|w| w.label == "main")
        {
            window.visible = false
        }
    }
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        // Second launches may request a single read-only Explorer review.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            tray::restore(app, "");
            system::review(app, args)
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init());
    builder
        .manage(Store::default())
        .manage(tray::Runtime::default())
        .manage(screen_commands::Runtime::default())
        .on_window_event(|w, e| {
            screen_commands::window_event(w, e);
            tray::window_event(w, e);
        })
        .on_tray_icon_event(tray::click)
        .on_menu_event(tray::menu_action)
        .setup(move |app| {
            system::review(
                app.handle(),
                std::env::args_os()
                    .map(|s| s.to_string_lossy().to_string())
                    .collect(),
            );
            if let Ok(mut bridge) = app.state::<Store>().browser.try_lock() {
                let _ = bridge.start();
            }
            let window = app.get_webview_window("main").ok_or("Нет главного окна")?;
            let mut initial = None;
            let _ = fit_main(&window, &mut initial);
            let last = Mutex::new(initial);
            let main = window.clone();
            window.on_window_event(move |event| {
                if matches!(
                    event,
                    tauri::WindowEvent::Moved(_) | tauri::WindowEvent::ScaleFactorChanged { .. }
                ) {
                    if let Ok(mut previous) = last.try_lock() {
                        let _ = fit_main(&main, &mut previous);
                    }
                }
            });
            if login && tray::login_icon(app.handle()).is_err() {
                window.show()?
            }
            Ok(())
        })
        .invoke_handler(restricted(tauri::generate_handler![
            screen_commands::display_count,
            screen_commands::display_start,
            screen_commands::display_end,
            screen_commands::display_ready,
            tray::monitor_configure,
            tray::monitor_sample,
            tray::monitor_login,
            tray::hidden_memory,
            tray::monitor_quick,
            tray::monitor_scan,
            tray::monitor_consumers,
            drives::monitor_volume,
            drives::removable_list,
            drives::removable_eject,
            drives::removable_delete,
            tray::network_test,
            tray::network_stop,
            tray::monitor_open,
            tray::monitor_show,
            tray::monitor_quit,
            diagnostics::save_report,
            diagnostics::disk_growth,
            diagnostics::clear_growth,
            diagnostics::hardware_info,
            diagnostics::peripherals_info,
            diagnostics::clear_readings,
            maintenance::upkeep_status,
            maintenance::upkeep_start,
            maintenance::upkeep_space,
            diagnostics::background_items,
            diagnostics::background_change,
            diagnostics::clear_observed,
            applications::registered_apps,
            applications::app_observe,
            applications::app_measure,
            applications::app_measure_start,
            applications::app_launch,
            applications::installer_info,
            applications::app_plugins,
            applications::update_status,
            applications::update_apply,
            applications::store_status,
            applications::store_apply,
            analyze,
            connections::online_profiles,
            connections::online_connect,
            connections::online_cancel,
            connections::online_forget,
            connections::online_permissions,
            connections::online_drive,
            connections::online_match,
            connections::online_review,
            connections::online_trash,
            connections::mail_read,
            connections::mail_preview,
            connections::mail_sizes,
            connections::mail_subscriptions,
            connections::mail_review,
            connections::mail_apply,
            cloud_sources,
            cloud_pick,
            cloud_preview,
            cloud_receipts,
            system_locale,
            exclusion_list,
            exclusion_add,
            exclusion_remove,
            exclusion_reset,
            support_link,
            system::shell_request,
            system::shell_menu,
            system::pc_ready,
            system::feedback_sound,
            system::clear_profile,
            updates::check_update,
            updates::install_update,
            analyze_disk,
            storage_sources,
            app_catalog,
            package_list,
            applications::package_details,
            applications::package_alerts,
            maintenance::studio_list,
            maintenance::studio_remove,
            advice_enable,
            advice_models,
            advice_explain,
            model_list,
            model_remove,
            maintenance::asset_list,
            maintenance::settings_diagnosis,
            maintenance::attachment_preview,
            maintenance::clean_assets,
            maintenance::local_profiles,
            browser_link,
            privacy_commands::wifi_profiles,
            privacy_commands::wifi_forget,
            privacy_commands::permissions_list,
            privacy_commands::permission_change,
            privacy_commands::recent_list,
            privacy_commands::remove_recent,
            maintenance::bin_items,
            maintenance::bin_remove,
            bin_list,
            empty_bin,
            inspect_resources,
            upgrade_package,
            library_change,
            pick_folder,
            disk_search,
            disk_page,
            disk_usage,
            disk_level,
            disk_prepare_delete,
            disk_begin_read,
            disk_cancel_read,
            preview_file,
            compare_photos,
            disk_delete,
            find_remnants,
            delete_remnants,
            startup_list,
            startup_change,
            task_list,
            task_close,
            stop,
            stored,
            apply,
            system_info,
            app_review,
            uninstall,
            flush_dns,
            browse::location_open,
            browse::location_step,
            browse::location_close
        ]))
        .run(context)
        .expect("Tauri");
}
