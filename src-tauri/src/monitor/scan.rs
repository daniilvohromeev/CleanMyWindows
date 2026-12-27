use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

#[derive(Default, Clone, Serialize)]
pub struct Status {
    pub id: String,
    pub active: bool,
    pub completed: bool,
    pub checked: usize,
    pub quick: bool,
}
#[derive(Default)]
pub struct Shared(Mutex<Status>);
pub struct Run<'a> {
    shared: &'a Shared,
    id: String,
}
impl Shared {
    pub fn start(&self, smart: bool, quick: bool) -> Option<Run<'_>> {
        let mut entry = self.0.lock().ok()?;
        if !smart {
            *entry = Status::default();
            return None;
        }
        let id = crate::now().to_string();
        *entry = Status {
            id: id.clone(),
            active: true,
            quick,
            ..Default::default()
        };
        Some(Run { shared: self, id })
    }
    pub fn status(&self) -> Status {
        self.0.lock().map(|s| s.clone()).unwrap_or_default()
    }
    pub fn stop(&self, id: &str, signal: &AtomicBool) -> bool {
        let Ok(s) = self.0.lock() else { return false };
        if s.id != id || !s.active {
            return false;
        }
        signal.store(true, Ordering::Relaxed);
        true
    }
}
impl Run<'_> {
    pub fn progress(&self, count: usize) {
        if let Ok(mut s) = self.shared.0.lock() {
            if s.id == self.id {
                s.checked = s.checked.max(count);
            }
        }
    }
    pub fn finish(self, count: usize) {
        if let Ok(mut s) = self.shared.0.lock() {
            if s.id == self.id {
                s.active = false;
                s.completed = true;
                s.checked = count;
            }
        }
    }
}
impl Drop for Run<'_> {
    fn drop(&mut self) {
        if let Ok(mut s) = self.shared.0.lock() {
            if s.id == self.id {
                s.active = false
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn completed_or_replaced_run_cannot_cancel_other_operations() {
        let shared = Shared::default();
        let stop = AtomicBool::new(false);
        let first = shared.start(true, true).unwrap();
        first.progress(88);
        first.progress(41);
        assert_eq!(shared.status().checked, 88);
        let token = shared.status().id;
        first.finish(122);
        assert!(shared.status().completed);
        assert!(!shared.stop(&token, &stop));
        let second = shared.start(true, false).unwrap();
        assert!(!shared.stop(&token, &stop));
        assert!(!stop.load(Ordering::Relaxed));
        assert!(shared.stop(&shared.status().id, &stop));
        drop(second);
        assert!(!shared.status().active && !shared.status().completed);
        shared.start(false, false);
        assert!(shared.status().id.is_empty())
    }
}
