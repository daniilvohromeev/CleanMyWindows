// Windows can briefly move focus between the notification area, the native
// window and WebView2 during activation. Never close on that first hand-off.
use std::time::{Duration, Instant};

const ACTIVATION: Duration = Duration::from_millis(350);
pub const BLUR_SETTLE: Duration = Duration::from_millis(120);

#[derive(Default)]
pub struct Popup {
    revision: u64,
    opening: bool,
    shown: Option<Instant>,
    focused: bool,
}

impl Popup {
    pub fn begin(&mut self) -> Option<u64> {
        if self.opening {
            return None;
        }
        self.reset();
        self.opening = true;
        Some(self.revision)
    }

    fn pending(&self, ticket: u64) -> bool {
        self.opening && self.revision == ticket
    }

    pub fn shown(&mut self, ticket: u64, now: Instant) -> bool {
        if !self.pending(ticket) {
            return false;
        }
        self.opening = false;
        self.shown = Some(now);
        true
    }

    pub fn reset(&mut self) {
        self.revision = self.revision.wrapping_add(1);
        self.shown = None;
        self.focused = false;
        self.opening = false;
    }

    pub fn focus(&mut self, active: bool, now: Instant) -> Option<u64> {
        let since = self.shown?;
        self.revision = self.revision.wrapping_add(1);
        let had_focus = self.focused;
        self.focused = active;
        (!active && had_focus && now.saturating_duration_since(since) >= ACTIVATION)
            .then_some(self.revision)
    }

    pub fn should_close(&self, ticket: u64) -> bool {
        self.revision == ticket && self.shown.is_some() && !self.focused
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transient_webview_focus_does_not_close_the_popup() {
        let mut p = Popup::default();
        let now = Instant::now();
        let id = p.begin().unwrap();
        assert_eq!(p.begin(), None);
        assert_eq!(p.focus(false, now), None);
        assert!(p.shown(id, now));
        assert_eq!(p.focus(false, now), None);
        p.focus(true, now);
        assert_eq!(p.focus(false, now + Duration::from_millis(80)), None);
        let later = now + Duration::from_secs(2);
        p.focus(true, later);
        let old = p.focus(false, later).unwrap();
        p.focus(true, later + Duration::from_millis(30));
        assert!(!p.should_close(old));
        let next = p.focus(false, later + Duration::from_secs(1)).unwrap();
        assert!(p.should_close(next));
        p.reset();
        assert!(!p.should_close(next));
    }
    #[test]
    fn menu_and_reopen_invalidate_old_window_events() {
        let mut p = Popup::default();
        let now = Instant::now();
        let first = p.begin().unwrap();
        p.reset();
        let second = p.begin().unwrap();
        assert!(!p.shown(first, now));
        assert!(p.shown(second, now));
        p.focus(true, now);
        let close = p.focus(false, now + Duration::from_secs(1)).unwrap();
        let third = p.begin().unwrap();
        assert!(p.shown(third, now));
        assert!(!p.should_close(close));
    }
}
