use crate::tasks;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};

#[derive(Clone, Serialize)]
pub struct Process {
    pub id: String,
    pub name: String,
    pub pid: u32,
    pub group: String,
    pub size: Option<u64>,
    pub cpu: Option<f64>,
    pub sustained: Option<f64>,
    pub hung: bool,
}
#[derive(Default)]
pub struct Consumers {
    monitor: tasks::Monitor,
    last: u64,
    cache: Vec<Process>,
    samples: HashMap<String, VecDeque<f64>>,
    waiting: HashMap<String, u8>,
}
impl Consumers {
    pub fn read(&mut self) -> Result<Vec<Process>, String> {
        let now = crate::now() / 1_000_000;
        if self.last != 0 && now >= self.last && now - self.last < 950 {
            return Ok(self.cache.clone());
        }
        if now < self.last || now - self.last > 90_000 {
            *self = Self::default()
        }
        let list = self.monitor.refresh()?;
        Ok(self.update(list, now))
    }
    fn update(&mut self, list: Vec<tasks::Task>, now: u64) -> Vec<Process> {
        use sha2::{Digest, Sha256};
        let mut samples = std::mem::take(&mut self.samples);
        let mut waiting = std::mem::take(&mut self.waiting);
        let mut rows = Vec::new();
        for task in list {
            if task.id.ends_with(":unknown") {
                continue;
            }
            let count = if task.hung && task.closable {
                waiting
                    .remove(&task.id)
                    .unwrap_or_default()
                    .saturating_add(1)
            } else {
                0
            };
            self.waiting.insert(task.id.clone(), count);
            let sustained = task.cpu.and_then(|cpu| {
                let mut recent = samples.remove(&task.id).unwrap_or_default();
                if recent.len() == 6 {
                    recent.pop_front();
                }
                recent.push_back(cpu);
                let value = if recent.len() >= 3 {
                    // Median resists a single short CPU spike.
                    let mut sorted = recent.iter().copied().collect::<Vec<_>>();
                    sorted.sort_by(f64::total_cmp);
                    Some(sorted[(sorted.len() - 1) / 2])
                } else {
                    None
                };
                self.samples.insert(task.id.clone(), recent);
                value
            });
            let group = if task.path.is_empty() {
                task.id.clone()
            } else {
                Sha256::digest(task.path.to_lowercase().as_bytes())
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect()
            };
            rows.push(Process {
                id: task.id,
                pid: task.pid,
                name: task.name,
                group,
                size: task.size,
                cpu: task.cpu,
                sustained,
                hung: count >= 3,
            })
        }
        self.last = now;
        self.cache = rows.clone();
        rows
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn sample(id: &str, active: bool, load: f64) -> tasks::Task {
        let mut t = tasks::Task::default();
        t.id = id.into();
        t.name = "Demo".into();
        t.pid = 101;
        t.hung = active;
        t.closable = true;
        t.cpu = Some(load);
        t
    }
    #[test]
    fn requires_repeated_hangs_and_ignores_single_spikes() {
        let mut c = Consumers::default();
        for load in [1.0, 98.0] {
            assert!(!c.update(vec![sample("101:1", true, load)], 1000)[0].hung)
        }
        let sustained = &c.update(vec![sample("101:1", true, 2.0)], 2000)[0];
        assert!(sustained.hung);
        assert_eq!(sustained.sustained, Some(2.0));
        assert!(!c.update(vec![sample("101:1", false, 20.0)], 3000)[0].hung);
        let replaced = &c.update(vec![sample("101:2", true, 1.0)], 4000)[0];
        assert!(!replaced.hung && replaced.sustained.is_none())
    }
}
