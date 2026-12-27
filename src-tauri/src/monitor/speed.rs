// A user-started, bounded HTTPS transfer. No local content, progress
// telemetry, packets, peer discovery or unattended runs.
use futures_util::future::{AbortHandle, Abortable};
use serde::Serialize;
use std::sync::Mutex;
const FAILED: &str = "Не удалось завершить тест скорости";
const CANCEL: &str = "Измерение остановлено";
const DOWN: usize = 8 * 1024 * 1024;
const UP: usize = 2 * 1024 * 1024;
#[derive(Default)]
pub struct Test {
    running: Mutex<Option<(String, AbortHandle)>>,
}
#[derive(Serialize)]
pub struct Measurement {
    pub download: f64,
    pub upload: f64,
    pub latency: f64,
    pub timestamp: u64,
}
impl Test {
    pub fn stop(&self, job: &str) {
        if let Ok(guard) = self.running.lock() {
            if let Some((_, task)) = guard.as_ref().filter(|(k, _)| k == job) {
                task.abort()
            }
        }
    }
    pub async fn run(&self, key: String) -> Result<Measurement, String> {
        if key.len() != 36 || !key.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
            return Err(FAILED.into());
        }
        let (handle, registration) = AbortHandle::new_pair();
        {
            let mut active = self.running.lock().map_err(|_| FAILED)?;
            if active.is_some() {
                return Err("Измерение уже выполняется".into());
            }
            *active = Some((key, handle));
        }
        let result = Abortable::new(measure(), registration).await;
        self.running.lock().map_err(|_| FAILED)?.take();
        result.map_err(|_| CANCEL)?.map_err(String::from)
    }
}
#[cfg(any(windows, test))]
fn megabits(bytes: usize, millis: f64) -> Option<f64> {
    if millis.is_finite() && millis > 0.0 && bytes > 0 {
        Some(bytes as f64 * 8.0 / (millis * 1000.0))
    } else {
        None
    }
}
#[cfg(windows)]
async fn measure() -> Result<Measurement, &'static str> {
    use std::time::{Duration, Instant};
    let api = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| FAILED)?;
    let transfer = |bytes: usize, up: bool| {
        let api = &api;
        async move {
            let request = if up {
                api.post("https://speed.cloudflare.com/__up")
                    .header("Content-Type", "application/octet-stream")
                    .body(vec![0u8; bytes])
            } else {
                api.get(format!("https://speed.cloudflare.com/__down?bytes={bytes}"))
            }
            .header("Cache-Control", "no-store")
            .header("Accept-Encoding", "identity");
            let start = Instant::now();
            let mut response = request.send().await.map_err(|_| FAILED)?;
            if !response.status().is_success() {
                return Err(FAILED);
            }
            let mut received = 0;
            while let Some(part) = response.chunk().await.map_err(|_| FAILED)? {
                received += part.len();
                if received > if up { 65536 } else { bytes } {
                    return Err(FAILED);
                }
            }
            if !up && received != bytes {
                return Err(FAILED);
            }
            Ok(start.elapsed().as_secs_f64() * 1000.0)
        }
    };
    let mut timings = [0.0; 3];
    for dt in &mut timings {
        *dt = transfer(0, false).await?
    }
    timings.sort_by(f64::total_cmp);
    let download = megabits(DOWN, transfer(DOWN, false).await?).ok_or(FAILED)?;
    let upload = megabits(UP, transfer(UP, true).await?).ok_or(FAILED)?;
    Ok(Measurement {
        latency: timings[1],
        download,
        upload,
        timestamp: crate::now() / 1_000_000,
    })
}
#[cfg(not(windows))]
async fn measure() -> Result<Measurement, &'static str> {
    let _ = (DOWN, UP);
    Err(FAILED)
}
#[test]
fn transfer_rate_uses_measured_time() {
    assert_eq!(megabits(1_000_000, 1000.0), Some(8.0));
    assert_eq!(megabits(1000, 0.0), None);
    assert_eq!(DOWN + UP, 10 * 1024 * 1024);
    let (a, _) = AbortHandle::new_pair();
    let t = Test {
        running: Mutex::new(Some(("abc".into(), a.clone()))),
    };
    t.stop("different");
    assert!(!a.is_aborted());
    t.stop("abc");
    assert!(a.is_aborted());
}
