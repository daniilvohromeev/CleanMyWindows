use super::{busy, Store};
use cleanmywindows::{
    cleanup,
    monitor::{Alerts, Notice, Preferences, Sample, Sampler},
    removal, scan_with, volumes,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    Window, WindowEvent,
};
#[cfg(windows)]
use tauri_plugin_notification::NotificationExt;

const ID: &str = "cmw";
const WIDGET: &str = "monitor";
const UNAVAILABLE: &str = "Не удалось показать значок в трее";
const PREFS: &str = "Не удалось применить настройки мониторинга";

#[derive(Default)]
pub struct Runtime {
    settings: Mutex<Preferences>,
    sampler: Mutex<Sampler>,
    consumers: Mutex<cleanmywindows::monitor::consumers::Consumers>,
    speed: cleanmywindows::monitor::speed::Test,
    alerts: Mutex<Alerts>,
    worker: Mutex<Option<Worker>>,
    changing: Mutex<()>,
    opening: AtomicBool,
    widget_stop: AtomicBool,
    quick: Mutex<()>,
    exiting: AtomicBool,
    last_hidden: Mutex<Option<(u64, u64)>>,
}

struct Worker {
    end: Arc<AtomicBool>,
    handle: std::thread::Thread,
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.end.store(true, Ordering::Release);
        self.handle.unpark();
    }
}
impl Runtime {
    pub(crate) fn options(&self) -> Preferences {
        self.settings.lock().map(|p| p.clone()).unwrap_or_default()
    }
    fn processes(&self) -> Result<Vec<cleanmywindows::monitor::consumers::Process>, String> {
        self.consumers.lock().map_err(|_| busy())?.read()
    }
    fn sample(&self) -> Result<Sample, String> {
        self.sampler
            .lock()
            .map(|mut sampler| {
                let mut sample = sampler.read();
                let limit = self.options().memory_percent;
                sample.pressure =
                    sample
                        .total
                        .zip(sample.available)
                        .and_then(|(total, available)| {
                            cleanmywindows::monitor::counters::pressure(
                                total,
                                available,
                                sample.details.as_ref(),
                                if limit == 0 { 90 } else { limit },
                            )
                        });
                sample
            })
            .map_err(|_| busy())
    }
}
pub fn login_icon(app: &AppHandle) -> tauri::Result<()> {
    let lang = super::system_locale().unwrap_or_default();
    let options = Preferences {
        enabled: true,
        lang: if lang.starts_with("ru") { "ru" } else { "en" }.into(),
        ..Default::default()
    };
    set_icon(app, &options)?;
    if let Ok(mut stored) = app.state::<Runtime>().settings.lock() {
        *stored = options
    }
    Ok(())
}
#[tauri::command]
pub async fn monitor_login(
    app: AppHandle,
    enabled: Option<bool>,
) -> Result<cleanmywindows::startup::Login, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rt = app.state::<Runtime>();
        let _changing = rt.changing.try_lock().map_err(|_| busy())?;
        if enabled == Some(true) && (!rt.options().enabled || app.tray_by_id(ID).is_none()) {
            return Err(PREFS.into());
        }
        cleanmywindows::startup::login(enabled)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn hidden_memory(state: tauri::State<Runtime>) -> Option<(u64, u64)> {
    state.last_hidden.lock().ok().and_then(|x| *x)
}
pub(super) fn restore(app: &AppHandle, route: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if !route.is_empty() {
            let _ = w.emit_to("main", "tray-action", route);
        }
    }
}

fn open_widget(app: &AppHandle, x: f64, y: f64) -> tauri::Result<()> {
    let state = app.state::<Runtime>();
    if !state.options().enabled {
        return Ok(());
    }
    if let Some(w) = app.get_webview_window(WIDGET) {
        if w.is_visible()? {
            w.destroy()?;
            return Ok(());
        }
        w.show()?;
        return w.set_focus();
    }
    let display = app.monitor_from_point(x, y)?.or(app.primary_monitor()?);
    let scale = display.as_ref().map_or(1.0, |m| m.scale_factor()).max(0.5);
    let mut width = 386.0f64;
    let mut height = 530.0f64;
    let mut origin = None;
    if let Some(display) = display {
        let area = display.work_area();
        let margin = (scale * 10.).round() as i32;
        let left = area.position.x + margin;
        let top = area.position.y + margin;
        let right = area.position.x + area.size.width as i32 - margin;
        let bottom = area.position.y + area.size.height as i32 - margin;
        width = width.min(f64::from((right - left).max(1)) / scale);
        height = height.min(f64::from((bottom - top).max(1)) / scale);
        let w = (width * scale).round() as i32;
        let h = (height * scale).round() as i32;
        let px = (x as i32 - w / 2).clamp(left, (right - w).max(left));
        let py = if y as i32 - h - margin >= top {
            y as i32 - h - margin
        } else {
            y as i32 + margin
        };
        origin = Some(PhysicalPosition::new(
            px,
            py.clamp(top, (bottom - h).max(top)),
        ));
    }
    let w = WebviewWindowBuilder::new(app, WIDGET, WebviewUrl::App("index.html".into()))
        .title("CleanMyWindows")
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .visible(false)
        .inner_size(width, height)
        .build()?;
    if !state.options().enabled {
        return w.destroy();
    }
    if let Some(p) = origin {
        w.set_position(p)?;
        w.set_size(tauri::LogicalSize::new(width, height))?;
    }
    w.show()?;
    w.set_focus()
}

pub fn click(app: &AppHandle, event: TrayIconEvent) {
    if event.id().as_ref() != ID {
        return;
    }
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        position,
        ..
    } = event
    {
        if app.state::<Runtime>().opening.swap(true, Ordering::AcqRel) {
            return;
        }
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if open_widget(&app, position.x, position.y).is_err() {
                restore(&app, "health");
            }
            app.state::<Runtime>()
                .opening
                .store(false, Ordering::Release);
        });
    }
}

pub fn menu_action(app: &AppHandle, event: tauri::menu::MenuEvent) {
    match event.id().as_ref() {
        "cmw_open" => restore(app, ""),
        "cmw_disk" => restore(app, "space"),
        "cmw_health" => restore(app, "health"),
        "cmw_scan" => restore(app, "scan"),
        "cmw_quit" => restore(app, "quit"),
        _ => {}
    }
}
fn menu(app: &AppHandle, english: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let row = |id: &str, ru: &str, en: &str| {
        MenuItem::with_id(app, id, if english { en } else { ru }, true, None::<&str>)
    };
    let show = row("cmw_open", "Открыть CleanMyWindows", "Open CleanMyWindows")?;
    let health = row("cmw_health", "Состояние компьютера", "PC health")?;
    let disk = row("cmw_disk", "Анализ диска", "Disk Analysis")?;
    let scan = row("cmw_scan", "Запустить умную проверку", "Start Smart Scan")?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = row("cmw_quit", "Выйти", "Quit")?;
    Menu::with_items(app, &[&show, &health, &disk, &scan, &sep, &quit])
}
fn set_icon(app: &AppHandle, p: &Preferences) -> tauri::Result<()> {
    let m = menu(app, p.lang == "en")?;
    if let Some(icon) = app.tray_by_id(ID) {
        return icon.set_menu(Some(m));
    }
    let mut builder = TrayIconBuilder::with_id(ID)
        .tooltip("CleanMyWindows")
        .show_menu_on_left_click(false)
        .menu(&m);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
pub fn window_event(window: &Window, event: &WindowEvent) {
    let state = window.state::<Runtime>();
    if window.label() == WIDGET {
        match event {
            WindowEvent::Focused(false) => {
                let _ = window.destroy();
            }
            WindowEvent::Destroyed => state.widget_stop.store(true, Ordering::Release),
            _ => {}
        }
        return;
    }
    if window.label() != "main" {
        return;
    }
    if let WindowEvent::CloseRequested { api, .. } = event {
        let p = state.options();
        if p.enabled
            && p.minimize
            && !state.exiting.load(Ordering::Acquire)
            && window.app_handle().tray_by_id(ID).is_some()
            && window.hide().is_ok()
        {
            api.prevent_close();
            let app = window.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                std::thread::sleep(Duration::from_secs(8));
                if app
                    .get_webview_window("main")
                    .is_some_and(|w| w.is_visible().ok() == Some(false))
                {
                    if let Some(n) = cleanmywindows::tasks::own_memory() {
                        if let Ok(mut last) = app.state::<Runtime>().last_hidden.lock() {
                            *last = Some((
                                n,
                                std::time::SystemTime::now()
                                    .duration_since(std::time::UNIX_EPOCH)
                                    .unwrap_or_default()
                                    .as_millis() as u64,
                            ))
                        }
                    }
                }
            });
        }
    }
    if let WindowEvent::Destroyed = event {
        if let Ok(mut worker) = state.worker.lock() {
            worker.take();
        }
        if let Some(w) = window.get_webview_window(WIDGET) {
            let _ = w.destroy();
        }
    }
}

fn report(app: &AppHandle, n: Notice, p: &Preferences) {
    let _ = app.emit_to("main", "monitor-notice", &n);
    #[cfg(not(windows))]
    let _ = p;
    #[cfg(windows)]
    if p.notify && !p.in_app.contains(&n.kind) {
        let en = p.lang == "en";
        let body = match (n.kind.as_str(), en) {
            ("disk", true) => format!(
                "{} is running low on free space. Review Disk Analysis.",
                n.drive
            ),
            ("disk", false) => format!(
                "На {} мало свободного места. Откройте анализ диска.",
                n.drive
            ),
            ("memory", true) => format!(
                "Memory usage has reached {}%. Review running apps.",
                n.value
            ),
            ("memory", false) => format!(
                "Занято {}% памяти. Проверьте запущенные приложения.",
                n.value
            ),
            ("removed", true) => "An app may have been uninstalled. Check for leftovers.".into(),
            ("removed", false) => "Похоже, приложение удалено. Можно проверить потеряшки.".into(),
            ("external", true) => format!("Drive {} connected.", n.drive),
            ("external", false) => format!("Подключён диск {}", n.drive),
            ("externalLow", true) => format!("Drive {} is low on space.", n.drive),
            ("externalLow", false) => format!("На внешнем диске {} мало места.", n.drive),
            ("driveHealth", true) => {
                format!("Back up your files. Check the health of {}.", n.drive)
            }
            ("driveHealth", false) => format!(
                "Создайте резервную копию. Проверьте накопитель {}.",
                n.drive
            ),
            ("temperature", true) => format!("{} reached your temperature threshold.", n.drive),
            ("temperature", false) => format!("{} достиг заданного порога температуры.", n.drive),
            ("bin", true) => format!("Review the Recycle Bin on {}.", n.drive),
            ("bin", false) => format!("Проверьте корзину диска {}.", n.drive),
            ("accessory", true) => format!("{} battery is low.", n.drive),
            ("accessory", false) => format!("Низкий заряд устройства {}.", n.drive),
            ("hung", true) => format!("{} is not responding. Check its window.", n.drive),
            ("hung", false) => format!("{} не отвечает. Проверьте окно приложения.", n.drive),
            ("battery", true) => "Battery is low. Review power use.".into(),
            ("battery", false) => "Батарея разряжается. Проверьте энергопотребление.".into(),
            (_, true) => "Time for a new Smart Scan.".into(),
            (_, false) => "Пора проверить компьютер. Откройте умную проверку.".into(),
        };
        if app
            .notification()
            .builder()
            .title("CleanMyWindows")
            .body(body)
            .show()
            .is_err()
        {
            let _ = app.emit_to("main", "monitor-delivery-error", ());
        }
    }
}

fn start_worker(app: AppHandle) -> Result<Worker, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let end = stop.clone();
    let join = std::thread::Builder::new()
        .name("cmw-monitor".into())
        .spawn(move || {
            let mut inventory = None::<Instant>;
            let mut hardware = None::<Instant>;
            let mut peripherals = None::<Instant>;
            let mut round = 0;
            while !end.load(Ordering::Acquire) {
                let state = app.state::<Runtime>();
                let p = state.options();
                if !p.enabled {
                    break;
                }
                if let Ok(sample) = state.sample() {
                    let survey =
                        round == 0 && (p.on("disk") || p.on("external") || p.on("externalLow"));
                    let disks = if survey { volumes::list() } else { vec![] };
                    let bins = if round == 0 && p.on("bin") {
                        Some(cleanmywindows::resources::bins())
                    } else {
                        None
                    };
                    let tasks = if p.on("hung") {
                        state.processes().ok()
                    } else {
                        None
                    };
                    let store = app.state::<Store>();
                    let sensors = if p.sensor_watch
                        && hardware.is_none_or(|t| t.elapsed() >= Duration::from_secs(600))
                    {
                        hardware = Some(Instant::now());
                        super::diagnostics::readings(&app, &store).ok()
                    } else {
                        None
                    };
                    let devices = if p.on("accessory")
                        && peripherals.is_none_or(|t| t.elapsed() >= Duration::from_secs(300))
                    {
                        peripherals = Some(Instant::now());
                        super::diagnostics::accessories(&store).ok()
                    } else {
                        None
                    };
                    let installed = if p.removed
                        && inventory.is_none_or(|t| t.elapsed() >= Duration::from_secs(300))
                    {
                        inventory = Some(Instant::now());
                        removal::inventory()
                            .ok()
                            .map(|apps| apps.into_iter().map(|item| item.id).collect())
                    } else {
                        None
                    };
                    if !p.removed {
                        inventory = None
                    }
                    if end.load(Ordering::Acquire) {
                        break;
                    }
                    let mut pending = Vec::new();
                    if let Ok(mut alerts) = state.alerts.lock() {
                        if state.options() != p || end.load(Ordering::Acquire) {
                            continue;
                        }
                        pending = alerts.evaluate(&p, &sample, &disks);
                        let now = sample.timestamp;
                        if survey && disks.is_empty() {
                            alerts.storage(&p, &[], now);
                        }
                        if let Some(b) = bins {
                            pending.extend(alerts.bins(&p, &b, now))
                        }
                        if let Some(processes) = tasks {
                            pending.extend(alerts.processes(&p, &processes, now))
                        }
                        for data in [sensors, devices].into_iter().flatten() {
                            pending.extend(alerts.instruments(&p, &data, now));
                            let _ = app.emit_to("main", "monitor-provider", data);
                        }
                        if let Some(apps) = installed {
                            pending.extend(alerts.observe(apps, sample.timestamp));
                        }
                        let cleared = alerts.resolved();
                        if !cleared.is_empty() {
                            let _ = app.emit_to("main", "monitor-resolved", cleared);
                        }
                        if alerts.flush().is_err() {
                            let _ = app.emit_to("main", "monitor-storage-error", ());
                        }
                    }
                    if state.options() == p {
                        for n in pending {
                            if !end.load(Ordering::Acquire) {
                                report(&app, n, &p);
                            }
                        }
                    }
                }
                round = (round + 1) % 3;
                std::thread::park_timeout(Duration::from_secs(20));
            }
        })
        .map_err(|_| PREFS.to_owned())?;
    Ok(Worker {
        end: stop,
        handle: join.thread().clone(),
    })
}

#[tauri::command]
pub async fn monitor_configure(app: AppHandle, prefs: Preferences) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Runtime>();
        let _change = state.changing.lock().map_err(|_| PREFS)?;
        let p = prefs.validated();
        let prev = state.options();
        if p.enabled && (!prev.enabled || prev.lang != p.lang || app.tray_by_id(ID).is_none()) {
            set_icon(&app, &p).map_err(|_| UNAVAILABLE)?;
        }
        if !p.enabled && prev.enabled && cleanmywindows::startup::login(None)?.registered {
            cleanmywindows::startup::login(Some(false))?;
        }
        *state.settings.lock().map_err(|_| PREFS)? = p.clone();
        if !p.enabled {
            if prev.enabled {
                restore(&app, "");
            }
            if let Some(w) = app.get_webview_window(WIDGET) {
                let _ = w.destroy();
            }
            app.remove_tray_by_id(ID);
        }
        let mut worker = state.worker.lock().map_err(|_| PREFS)?;
        if !p.background() {
            worker.take();
        } else if worker.is_none() {
            match start_worker(app.clone()) {
                Ok(started) => *worker = Some(started),
                Err(e) => {
                    *state.settings.lock().map_err(|_| PREFS)? = prev.clone();
                    if !prev.enabled {
                        app.remove_tray_by_id(ID);
                    }
                    return Err(e);
                }
            }
        }
        if !p.enabled {
            if let Ok(mut sampler) = state.sampler.lock() {
                *sampler = Sampler::default();
            }
        }
        if let Ok(mut alerts) = state.alerts.lock() {
            alerts.configure(&prev, &p);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn monitor_sample(app: AppHandle) -> Result<Sample, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Runtime>().sample())
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn monitor_consumers(
    app: AppHandle,
) -> Result<Vec<cleanmywindows::monitor::consumers::Process>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Runtime>().processes())
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn network_test(
    app: AppHandle,
    job: String,
) -> Result<cleanmywindows::monitor::speed::Measurement, String> {
    app.state::<Runtime>().speed.run(job).await
}
#[tauri::command]
pub fn network_stop(app: AppHandle, job: String) {
    app.state::<Runtime>().speed.stop(&job)
}
#[tauri::command]
pub fn monitor_open(app: AppHandle, target: String) -> Result<(), String> {
    if target == "current" {
        restore(&app, "");
        return Ok(());
    }
    if target == "summary" {
        restore(&app, "summary");
        return Ok(());
    }
    if let Some((kind, id)) = target.split_once('/') {
        if matches!(kind, "volume" | "bins" | "large")
            && id.len() == 64
            && id.bytes().all(|c| c.is_ascii_hexdigit())
        {
            restore(&app, &target);
            return Ok(());
        }
    }
    if let Some(id) = target.strip_prefix("process/") {
        let (pid, start) = id.split_once(':').ok_or(PREFS)?;
        if pid.parse::<u32>().is_err() || start.parse::<u64>().is_err() {
            return Err(PREFS.into());
        }
        restore(&app, &target);
        return Ok(());
    }
    if !matches!(
        target.as_str(),
        "health" | "smart" | "clean" | "space" | "settings" | "tasks" | "leftovers"
    ) {
        return Err(PREFS.into());
    }
    restore(&app, &target);
    Ok(())
}
#[tauri::command]
pub fn monitor_quit(app: AppHandle) {
    app.state::<Runtime>()
        .exiting
        .store(true, Ordering::Release);
    app.exit(0);
}
#[tauri::command]
pub fn monitor_scan(
    app: AppHandle,
    window: WebviewWindow,
    command: String,
    id: Option<String>,
) -> Result<cleanmywindows::monitor::scan::Status, String> {
    let state = app.state::<Store>();
    if window.label() != WIDGET || !app.state::<Runtime>().options().enabled {
        return Err(PREFS.into());
    }
    match command.as_str() {
        "status" => (),
        "start" if !state.scan.status().active => {
            app.emit_to("main", "tray-action", "scan")
                .map_err(|_| PREFS)?;
        }
        "start" => (),
        "stop" => {
            if !state
                .scan
                .stop(id.as_deref().unwrap_or_default(), &state.stop)
            {
                return Err("Проверка уже завершена".into());
            }
        }
        _ => return Err(PREFS.into()),
    }
    Ok(state.scan.status())
}
#[tauri::command]
pub async fn monitor_quick(
    app: AppHandle,
    window: WebviewWindow,
    days: u32,
) -> Result<serde_json::Value, String> {
    if window.label() != WIDGET {
        return Err(PREFS.into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let rt = app.state::<Runtime>();
        let _permit = rt.quick.try_lock().map_err(|_| busy())?;
        rt.widget_stop.store(false, Ordering::Release);
        if !rt.options().enabled || app.get_webview_window(WIDGET).is_none() {
            return Err(PREFS.into());
        }
        let state = app.state::<Store>();
        let _scan = state.files.try_lock().map_err(|_| busy())?;
        let rules = state.exclusions()?.clone();
        let roots = cleanup::sources("clean", false, &Default::default(), &rules).roots;
        let report = scan_with(
            &roots,
            days.clamp(1, 30),
            &rt.widget_stop,
            &rules,
            |_, _| {},
        )?;
        let mut count = 0u64;
        let mut bytes = 0u64;
        for file in report.files.iter().filter(|f| !f.locked) {
            count += 1;
            bytes = bytes.saturating_add(file.size);
        }
        let partial = report.limited || report.skipped > 0;
        let summary = serde_json::json!({"count":count,"bytes":bytes,"partial":partial});
        Ok(summary)
    })
    .await
    .map_err(|e| e.to_string())?
}
