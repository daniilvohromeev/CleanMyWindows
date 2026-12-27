use cleanmywindows::screens::{areas, Area, Phase, Session};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex,
};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

const ERROR: &str = "Не удалось подготовить все экраны. Попробуйте ещё раз.";
const CHANGED: &str = "Изменился состав экранов. Запустите режим заново.";
#[derive(Default)]
pub struct Runtime {
    current: Mutex<Option<Session>>,
    next: AtomicU64,
}

fn targets(app: &AppHandle) -> Result<Vec<Area>, String> {
    let views = areas(
        app.available_monitors()
            .map_err(|_| ERROR)?
            .into_iter()
            .map(|m| {
                let p = m.position();
                let size = m.size();
                Area {
                    x: p.x,
                    y: p.y,
                    w: size.width,
                    h: size.height,
                }
            }),
    );
    if views.is_empty() {
        return Err(ERROR.into());
    }
    Ok(views)
}

#[tauri::command]
pub fn display_count(app: AppHandle) -> Result<usize, String> {
    Ok(targets(&app)?.len())
}

// Only the session that created a surface can mark it ready or end it.
// This command cannot be used to pass a monitor ID, path or URL.
#[tauri::command]
pub fn display_ready(window: WebviewWindow) -> Result<u64, String> {
    let rt = window.state::<Runtime>();
    let mut state = rt.current.lock().map_err(|_| ERROR)?;
    state
        .as_mut()
        .and_then(|s| s.ready(window.label(), Instant::now()))
        .ok_or_else(|| ERROR.into())
}
fn stop(rt: &Runtime, label: &str) {
    if let Ok(mut state) = rt.current.lock() {
        if let Some(session) = state.as_mut() {
            session.stop(label);
        }
    }
}
#[tauri::command]
pub fn display_end(window: WebviewWindow) {
    stop(&window.state::<Runtime>(), window.label());
}

pub fn window_event(w: &Window, event: &WindowEvent) {
    if matches!(
        event,
        WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }
    ) {
        stop(&w.state::<Runtime>(), w.label());
    }
}

struct Round<'a> {
    state: &'a Runtime,
    windows: Vec<WebviewWindow>,
}
impl Drop for Round<'_> {
    fn drop(&mut self) {
        // Never hold the session lock across a window-system call.
        for w in self.windows.drain(..) {
            let _ = w.hide();
            let _ = w.destroy();
        }
        if let Ok(mut current) = self.state.current.lock() {
            *current = None;
        }
    }
}

fn run(app: AppHandle, count: usize) -> Result<(), String> {
    let screens = targets(&app)?;
    if screens.len() != count {
        return Err(CHANGED.into());
    }
    let state = app.state::<Runtime>();
    let session = Session::new(
        state.next.fetch_add(1, Ordering::Relaxed),
        screens.len(),
        Instant::now(),
    );
    let names: Vec<_> = session.labels().map(str::to_owned).collect();
    {
        let mut current = state.current.lock().map_err(|_| ERROR)?;
        if current.is_some() {
            return Err(super::busy());
        }
        *current = Some(session);
    }
    let mut round = Round {
        state: &state,
        windows: Vec::new(),
    };
    let phase = || -> Result<Phase, String> {
        let guard = state.current.lock().map_err(|_| ERROR)?;
        guard
            .as_ref()
            .map(|s| s.phase(Instant::now()))
            .ok_or_else(|| ERROR.into())
    };
    for (name, area) in names.into_iter().zip(&screens) {
        if phase()? == Phase::Stopped {
            return Ok(());
        }
        let window = WebviewWindowBuilder::new(&app, name, WebviewUrl::App("index.html".into()))
            .title("CleanMyWindows")
            .background_color(tauri::window::Color(0, 0, 0, 255))
            .decorations(false)
            .shadow(false)
            .visible(false)
            .focused(false)
            .resizable(false)
            .maximizable(false)
            .build()
            .map_err(|_| ERROR)?;
        round.windows.push(window.clone());
        window
            .set_position(PhysicalPosition::new(area.x, area.y))
            .map_err(|_| ERROR)?;
        window
            .set_size(PhysicalSize::new(area.w, area.h))
            .map_err(|_| ERROR)?;
    }
    let mut visible = false;
    let mut check = Instant::now();
    loop {
        match phase()? {
            Phase::Stopped | Phase::Expired => return Ok(()),
            Phase::Failed => return Err(ERROR.into()),
            Phase::Visible if !visible => {
                if targets(&app)? != screens {
                    return Err(CHANGED.into());
                }
                for (window, area) in round.windows.iter().zip(&screens) {
                    let center = PhysicalPosition::new(
                        f64::from(area.x) + f64::from(area.w) / 2.,
                        f64::from(area.y) + f64::from(area.h) / 2.,
                    );
                    window
                        .set_fullscreen_on_monitor(center)
                        .map_err(|_| ERROR)?;
                    window.show().map_err(|_| ERROR)?;
                }
                if let Some(w) = round.windows.first() {
                    w.set_focus().map_err(|_| ERROR)?;
                }
                visible = true;
            }
            _ => {}
        }
        if visible && Instant::now() >= check {
            if targets(&app)? != screens {
                return Err(CHANGED.into());
            }
            check = Instant::now() + Duration::from_secs(1);
        }
        // Native timeout survives a stopped renderer and uses a monotonic clock.
        std::thread::sleep(Duration::from_millis(80));
    }
}

// Building a WebView2 window in a synchronous command can deadlock on Windows.
#[tauri::command]
pub async fn display_start(app: AppHandle, count: usize) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || run(app, count))
        .await
        .map_err(|_| ERROR)?
}
