// Display geometry is physical. Do not mix logical pixels between monitors.
use std::collections::BTreeSet;
use std::time::{Duration, Instant};

pub const TIMEOUT: Duration = Duration::from_secs(120);
const STARTUP: Duration = Duration::from_secs(12);

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

pub fn areas(displays: impl IntoIterator<Item = Area>) -> Vec<Area> {
    let unique: BTreeSet<_> = displays
        .into_iter()
        .filter(|a| a.w != 0 && a.h != 0)
        .collect();
    unique.into_iter().collect()
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Phase {
    Preparing,
    Visible,
    Expired,
    Failed,
    Stopped,
}

pub struct Session {
    names: BTreeSet<String>,
    ready: BTreeSet<String>,
    since: Instant,
    stopped: bool,
}
impl Session {
    pub fn new(id: u64, count: usize, now: Instant) -> Self {
        Self {
            names: (0..count).map(|n| format!("screen-{id}-{n}")).collect(),
            ready: BTreeSet::new(),
            since: now,
            stopped: false,
        }
    }
    pub fn labels(&self) -> impl Iterator<Item = &str> {
        self.names.iter().map(|name| name.as_str())
    }
    pub fn ready(&mut self, name: &str, now: Instant) -> Option<u64> {
        if !self.names.contains(name)
            || !matches!(self.phase(now), Phase::Preparing | Phase::Visible)
        {
            return None;
        }
        self.ready.insert(name.to_owned());
        Some(
            TIMEOUT
                .saturating_sub(now.saturating_duration_since(self.since))
                .as_millis() as u64,
        )
    }
    pub fn stop(&mut self, name: &str) {
        if name == "main" || self.names.contains(name) {
            self.stopped = true;
        }
    }
    pub fn phase(&self, now: Instant) -> Phase {
        let elapsed = now.saturating_duration_since(self.since);
        if self.stopped {
            Phase::Stopped
        } else if elapsed >= TIMEOUT {
            Phase::Expired
        } else if self.names.is_empty() {
            Phase::Failed
        } else if self.ready == self.names {
            Phase::Visible
        } else if elapsed >= STARTUP {
            Phase::Failed
        } else {
            Phase::Preparing
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mirrors_share_a_surface_and_negative_coordinates_are_preserved() {
        let a = Area {
            x: -2560,
            y: -240,
            w: 2560,
            h: 1440,
        };
        let b = Area {
            x: 0,
            y: 0,
            w: 1920,
            h: 1080,
        };
        assert_eq!(areas([b, a, b, Area { w: 0, ..a }]), vec![a, b]);
    }
    #[test]
    fn no_partial_cover_or_extension_by_reloaded_clients() {
        let now = Instant::now();
        let mut session = Session::new(1, 2, now);
        assert!(session.ready("monitor", now).is_none());
        assert_eq!(session.ready("screen-1-0", now), Some(120000));
        assert_eq!(session.phase(now), Phase::Preparing);
        assert_eq!(session.phase(now + STARTUP), Phase::Failed);
        assert!(session.ready("screen-1-1", now + STARTUP).is_none());
        let mut live = Session::new(2, 2, now);
        live.ready("screen-2-1", now).unwrap();
        live.ready("screen-2-0", now).unwrap();
        assert_eq!(live.phase(now), Phase::Visible);
        live.stop("screen-1-0");
        assert_eq!(
            live.ready("screen-2-0", now + Duration::from_secs(100)),
            Some(20000)
        );
        assert_eq!(live.phase(now + TIMEOUT), Phase::Expired);
        assert_eq!(live.ready("screen-2-1", now + TIMEOUT), None);
    }
    #[test]
    fn exit_from_either_window_or_main_cancels_the_set() {
        let now = Instant::now();
        for name in ["main", "screen-7-0", "screen-7-1"] {
            let mut session = Session::new(7, 2, now);
            session.stop(name);
            assert_eq!(session.phase(now), Phase::Stopped);
            assert!(session.ready("screen-7-0", now).is_none());
        }
    }
}
