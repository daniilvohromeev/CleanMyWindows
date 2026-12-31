use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};

const CANCELLED: &str = "Проверка отменена. Ничего не удалено.";

// Reserve before dispatching blocking work. A late cancellation (including
// React effect cleanup) can only affect the read that opened its own dialog.
#[derive(Clone, Default)]
pub struct ReadJob(Arc<AtomicBool>);

impl ReadJob {
    pub(super) fn check(&self) -> Result<(), String> {
        if self.0.load(Ordering::Acquire) {
            Err(CANCELLED.into())
        } else {
            Ok(())
        }
    }

    fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }
}

#[derive(Default)]
struct Slot {
    generation: u32,
    active: Option<ReadJob>,
    claimed: bool,
}

#[derive(Default)]
pub struct Reads(Mutex<Slot>);

impl Reads {
    pub fn begin(&self) -> u32 {
        let mut slot = self.0.lock().unwrap();
        if let Some(previous) = slot.active.replace(ReadJob::default()) {
            previous.cancel();
        }
        slot.generation = slot.generation.wrapping_add(1);
        slot.claimed = false;
        slot.generation
    }

    pub fn claim(&self, id: u32) -> Result<ReadJob, String> {
        let mut slot = self.0.lock().unwrap();
        if id != slot.generation || slot.claimed {
            return Err(CANCELLED.into());
        }
        slot.claimed = true;
        slot.active.clone().ok_or_else(|| CANCELLED.into())
    }

    pub fn cancel(&self, id: u32) {
        let mut slot = self.0.lock().unwrap();
        if id == slot.generation {
            if let Some(job) = slot.active.take() {
                job.cancel();
            }
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Review,
    Updating,
    Checking,
    Deleting,
    Refreshing,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Progress {
    pub phase: Phase,
    pub done: usize,
    pub total: usize,
}

// Keep the channel quiet on fast disks, but never drop a phase boundary.
pub fn throttle(mut send: impl FnMut(Progress)) -> impl FnMut(Progress) {
    let mut last = Instant::now();
    move |event| {
        if event.phase == Phase::Refreshing
            || event.done == 0
            || event.done == event.total
            || last.elapsed() >= Duration::from_millis(75)
        {
            send(event);
            last = Instant::now();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation_before_dispatch_and_late_cleanup_are_isolated() {
        let reads = Reads::default();
        let first = reads.begin();
        reads.cancel(first);
        assert!(reads.claim(first).is_err());
        let next = reads.begin();
        let read = reads.claim(next).unwrap();
        assert!(reads.claim(next).is_err());
        let latest = reads.begin();
        assert!(read.check().is_err());
        reads.cancel(next);
        let fresh = reads.claim(latest).unwrap();
        assert!(fresh.check().is_ok());
        reads.cancel(latest);
        assert!(fresh.check().is_err());
    }
}
