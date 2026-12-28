use super::{consumers::Process, history, Sample};
use crate::{resources::Bin, volumes::Source};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
const HOUR: u64 = 3_600_000;
const DAY: u64 = 24 * HOUR;

#[derive(Default, Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Preferences {
    pub enabled: bool,
    pub minimize: bool,
    pub notify: bool,
    pub remind: bool,
    pub removed: bool,
    pub free_gb: u32,
    pub memory_percent: u32,
    pub lang: String,
    pub last_scan: u64,
    pub channels: Option<HashSet<String>>,
    pub in_app: HashSet<String>,
    pub reminder_days: u32,
    pub bin_gb: u32,
    pub snoozed: HashMap<String, u64>,
    pub sensor_watch: bool,
    pub thresholds: HashMap<String, u32>,
}
impl Preferences {
    pub fn validated(mut self) -> Self {
        self.free_gb = self.free_gb.clamp(1, 200);
        self.memory_percent = self.memory_percent.clamp(70, 99);
        self.bin_gb = self.bin_gb.clamp(1, 200);
        if ![1, 3, 7, 14, 30].contains(&self.reminder_days) {
            self.reminder_days = 7
        }
        self.snoozed.retain(|k, _| history::key_ok(k));
        self.thresholds
            .retain(|k, v| history::key_ok(k) && (30..=125).contains(v));
        if !self.enabled {
            self.minimize = false;
            self.notify = false;
            self.remind = false;
            self.removed = false;
            self.sensor_watch = false
        }
        self
    }
    pub fn on(&self, kind: &str) -> bool {
        self.enabled
            && match kind {
                "removed" => self.removed,
                "remind" => self.remind,
                _ => self.channels.as_ref().map_or_else(
                    || self.notify && matches!(kind, "disk" | "memory"),
                    |c| c.contains(kind),
                ),
            }
    }
    pub fn background(&self) -> bool {
        self.enabled
            && (self.sensor_watch
                || self.removed
                || self.remind
                || self
                    .channels
                    .as_ref()
                    .map_or(self.notify, |c| !c.is_empty()))
    }
}
#[derive(Default)]
pub struct Alerts {
    active: HashMap<String, u8>,
    last: HashMap<String, u64>,
    installed: Option<HashMap<String, String>>,
    missing: HashMap<String, String>,
    devices: Option<HashSet<String>>,
    present: HashMap<String, HashSet<String>>,
    quiet: HashMap<String, u64>,
    resolve: Vec<String>,
    dirty: bool,
}
fn identity(kind: &str, key: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(format!("{kind}/{key}").as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
#[derive(Serialize, Clone, Debug)]
pub struct Notice {
    pub kind: String,
    pub drive: String,
    pub value: u64,
    pub timestamp: u64,
    pub id: String,
    pub target: String,
}
impl Notice {
    fn new(kind: &str, key: &str, name: &str, value: u64, now: u64) -> Self {
        Self {
            kind: kind.into(),
            drive: name.into(),
            value,
            timestamp: now,
            id: identity(kind, key),
            target: key.into(),
        }
    }
}
fn product_signature(name: &str, publisher: &str, version: &str) -> Option<(String, String)> {
    let mut name = name.trim();
    if name.is_empty()
        || name.len() > 180
        || name.contains(['/', '\\', ':'])
        || name.chars().any(|c| c.is_control())
    {
        return None;
    }
    // An installer upgrade can replace the product GUID or include its
    // current version in DisplayName. Neither is evidence of removal.
    let version = version.trim();
    if version.bytes().next().is_some_and(|c| c.is_ascii_digit()) {
        for suffix in [
            format!(" {version}"),
            format!(" v{version}"),
            format!(" ({version})"),
        ] {
            if let Some(base) = name
                .strip_suffix(&suffix)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                name = base;
                break;
            }
        }
    }
    let identity = identity(
        "installed",
        &format!(
            "{}\0{}",
            publisher.trim().to_lowercase(),
            name.to_lowercase()
        ),
    );
    Some((identity, name.to_string()))
}
impl Alerts {
    pub fn applications(apps: &[crate::removal::Product]) -> HashMap<String, String> {
        apps.iter()
            .filter(|p| p.block.is_empty())
            .filter_map(|p| product_signature(&p.name, &p.publisher, &p.version))
            .collect()
    }
    #[cfg(test)]
    pub(super) fn cleared(&self) -> bool {
        self.installed.is_none() && self.last.is_empty()
    }

    pub fn configure(&mut self, prev: &Preferences, p: &Preferences) {
        if !p.enabled {
            *self = Self::default();
            return;
        }
        if !prev.enabled {
            self.last = history::load_times();
        }
        if !p.removed || !prev.removed {
            self.installed = None;
            self.missing.clear()
        }
        if prev.memory_percent != p.memory_percent
            || prev.free_gb != p.free_gb
            || prev.channels != p.channels
            || prev.thresholds != p.thresholds
            || prev.bin_gb != p.bin_gb
        {
            self.active.clear();
            self.devices = None;
        }
        for id in self.quiet.keys().chain(p.snoozed.keys()) {
            if self.quiet.get(id) != p.snoozed.get(id) {
                self.last.remove(id);
                self.active.remove(id);
                self.dirty = true;
            }
        }
        self.quiet = p.snoozed.clone();
        if p.last_scan != prev.last_scan || p.reminder_days != prev.reminder_days {
            self.resolve.push(identity("remind", ""))
        }
    }
    pub fn flush(&mut self) -> Result<(), String> {
        if self.dirty {
            history::remember(&self.last)?;
            self.dirty = false;
        }
        Ok(())
    }
    pub fn resolved(&mut self) -> Vec<String> {
        std::mem::take(&mut self.resolve)
    }
    fn allow(&mut self, id: &str, now: u64, cooldown: u64) -> bool {
        if self.quiet.get(id).is_some_and(|until| *until > now)
            || self
                .last
                .get(id)
                .is_some_and(|t| now.saturating_sub(*t) < cooldown)
        {
            return false;
        }
        self.last.insert(id.into(), now);
        self.dirty = true;
        true
    }
    fn signal(&mut self, message: Notice, bad: bool, required: u8) -> Option<Notice> {
        let id = message.id.as_str();
        if !bad {
            if self.active.remove(id).is_some() {
                self.resolve.push(id.to_string());
                if matches!(
                    message.kind.as_str(),
                    "accessory" | "battery" | "hung" | "driveHealth" | "external"
                ) {
                    self.last.remove(id);
                    self.dirty = true;
                }
            }
            return None;
        }
        let seq = self.active.entry(id.into()).or_default();
        *seq = seq.saturating_add(1);
        (*seq >= required && self.allow(id, message.timestamp, 6 * HOUR)).then_some(message)
    }
    fn reconcile(&mut self, kind: &str, all: HashSet<String>) {
        let before = self.present.entry(kind.into()).or_default();
        for gone in before.difference(&all) {
            self.active.remove(gone);
            self.resolve.push(gone.clone())
        }
        *before = all;
    }
    pub fn evaluate(&mut self, p: &Preferences, s: &Sample, drives: &[Source]) -> Vec<Notice> {
        let now = s.timestamp;
        let mut out = vec![];
        if !p.enabled {
            return out;
        }
        if let Some(used) = s.total.zip(s.available).and_then(|(total, available)| {
            total
                .saturating_sub(available)
                .saturating_mul(100)
                .checked_div(total)
        }) {
            out.extend(self.signal(
                Notice::new("memory", "", "", used, now),
                p.on("memory") && used >= p.memory_percent as u64,
                3,
            ))
        }
        if let Some(b) = &s.battery {
            let on_battery = b.ac == Some(false) && !b.charging;
            out.extend(self.signal(
                Notice::new("battery", "", "", b.percent.unwrap_or_default().into(), now),
                p.on("battery") && on_battery && b.percent.is_some_and(|v| v <= 15),
                3,
            ))
        } else {
            out.extend(self.signal(Notice::new("battery", "", "", 0, now), false, 3))
        }
        // An empty slice on the fast timer means no storage sample on this tick.
        if !drives.is_empty() {
            out.extend(self.storage(p, drives, now))
        }
        let period = if p.reminder_days == 0 {
            7
        } else {
            p.reminder_days
        } as u64
            * DAY;
        let reminder = Notice::new("remind", "", "", period / DAY, now);
        if p.remind
            && p.last_scan > 0
            && now.saturating_sub(p.last_scan) >= period
            && self.allow(&reminder.id, now, period)
        {
            out.push(reminder)
        }
        out
    }
    pub fn storage(&mut self, p: &Preferences, drives: &[Source], now: u64) -> Vec<Notice> {
        let mut connected = HashSet::new();
        let mut active = HashSet::new();
        let mut out = vec![];
        for d in drives.iter().filter(|v| !v.folder && v.total > 0) {
            let key = &d.id;
            let name = d.drive.display().to_string();
            let kind = if d.removable { "externalLow" } else { "disk" };
            if d.removable {
                connected.insert(key.clone());
                let notice = Notice::new("external", key, &name, d.free, now);
                active.insert(notice.id.clone());
                if p.on("external")
                    && self
                        .devices
                        .as_ref()
                        .is_some_and(|known| !known.contains(key))
                    && self.allow(&notice.id, now, 60_000)
                {
                    out.push(notice)
                }
            }
            let notice = Notice::new(kind, key, &name, d.free, now);
            active.insert(notice.id.clone());
            out.extend(self.signal(
                notice,
                p.on(kind) && d.free < (p.free_gb as u64) * 1024 * 1024 * 1024,
                3,
            ))
        }
        self.reconcile("volumes", active);
        self.devices = Some(connected);
        out
    }
    pub fn bins(&mut self, p: &Preferences, bins: &[Bin], now: u64) -> Vec<Notice> {
        let mut out = vec![];
        let mut keys = HashSet::new();
        for bin in bins {
            let bytes = bin.bytes.max(0) as u64;
            let notice = Notice::new(
                "bin",
                &bin.source,
                &bin.drive.display().to_string(),
                bytes,
                now,
            );
            keys.insert(notice.id.clone());
            out.extend(self.signal(
                notice,
                p.on("bin") && bytes >= p.bin_gb as u64 * 1024 * 1024 * 1024,
                2,
            ));
        }
        self.reconcile("bin", keys);
        out
    }
    pub fn processes(&mut self, p: &Preferences, processes: &[Process], now: u64) -> Vec<Notice> {
        let mut out = vec![];
        let mut keys = HashSet::new();
        for process in processes {
            let notice = Notice::new("hung", &process.id, &process.name, process.pid as u64, now);
            if process.hung || self.active.contains_key(&notice.id) {
                keys.insert(notice.id.clone());
                out.extend(self.signal(notice, p.on("hung") && process.hung, 1));
            }
        }
        self.reconcile("hung", keys);
        out
    }
    pub fn instruments(
        &mut self,
        p: &Preferences,
        report: &serde_json::Value,
        now: u64,
    ) -> Vec<Notice> {
        let mut out = vec![];
        for (group, kind) in [
            ("items", "accessory"),
            ("disks", "driveHealth"),
            ("disks", "temperature"),
            ("temperatures", "temperature"),
        ] {
            let Some(rows) = report[group].as_array() else {
                continue;
            };
            let mut present = HashSet::new();
            for row in rows {
                let Some(id) = row["key"].as_str().filter(|s| history::key_ok(s)) else {
                    continue;
                };
                let subject = row["name"].as_str().unwrap_or("").trim();
                let (value, bad) = match kind {
                    "accessory" => {
                        let Some(level) = row["level"].as_u64().filter(|v| *v <= 100) else {
                            continue;
                        };
                        if row["connected"] != true {
                            continue;
                        }
                        (level, level <= 20)
                    }
                    "driveHealth" => {
                        let state = match row["health"].as_str() {
                            Some("Healthy") => 0,
                            Some("Warning") => 1,
                            Some("Unhealthy") => 2,
                            _ => continue,
                        };
                        (state, state != 0)
                    }
                    _ => {
                        let metric = if group == "disks" { "temp" } else { "value" };
                        let Some(t) = row[metric].as_f64().filter(|v| v.is_finite() && *v > 0.0)
                        else {
                            continue;
                        };
                        (
                            t.round() as u64,
                            p.thresholds.get(id).is_some_and(|max| t >= *max as f64),
                        )
                    }
                };
                let event = Notice::new(kind, id, subject, value, now);
                present.insert(event.id.clone());
                out.extend(self.signal(event, p.on(kind) && bad, 2));
            }
            // Storage and processor providers can report independently.
            // One provider cannot clear another provider's alerts.
            let scope = if group == "disks" && kind == "temperature" {
                "driveTemperature"
            } else {
                kind
            };
            self.reconcile(scope, present)
        }
        out
    }
    pub fn observe(&mut self, apps: HashMap<String, String>, now: u64) -> Option<Notice> {
        if apps.is_empty() {
            return None;
        }
        let prev = self.installed.replace(apps.clone())?;
        let gone = prev
            .into_iter()
            .filter(|(k, _)| !apps.contains_key(k))
            .collect();
        let pending = std::mem::replace(&mut self.missing, gone);
        let mut missing = pending.iter().filter(|(k, _)| !apps.contains_key(*k));
        let (key, label) = missing.next()?;
        let count = 1 + missing.count() as u64;
        let msg = if count == 1 && !apps.values().any(|n| n.eq_ignore_ascii_case(label)) {
            Notice::new("removed", key, label, 1, now)
        } else {
            Notice::new("removed", "", "", count, now)
        };
        self.allow(&msg.id, now, HOUR).then_some(msg)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn updates_are_not_removals_and_confirmed_absence_keeps_one_owner() {
        let app =
            |name: &str, version: &str| product_signature(name, "Studio Ltd", version).unwrap();
        let old = app("Notes 2.1", "2.1");
        let new = app("Notes 2.2", "2.2");
        assert_eq!(old, new);
        let other = app("Tables", "1.0");
        let mut timer = Alerts::default();
        for (i, items) in [
            vec![old, other.clone()],
            vec![new.clone(), other.clone()],
            vec![new, other.clone()],
            vec![other.clone()],
        ]
        .into_iter()
        .enumerate()
        {
            assert!(timer
                .observe(items.into_iter().collect(), i as u64)
                .is_none());
        }
        let absent = timer.observe(HashMap::from([other]), 10).unwrap();
        assert_eq!((absent.drive.as_str(), absent.value), ("Notes", 1));
        assert!(product_signature("C:/wrong/path", "Publisher", "1").is_none());
    }
    fn prefs() -> Preferences {
        Preferences {
            enabled: true,
            channels: Some(
                [
                    "accessory",
                    "battery",
                    "disk",
                    "externalLow",
                    "external",
                    "temperature",
                    "driveHealth",
                ]
                .into_iter()
                .map(String::from)
                .collect(),
            ),
            ..Default::default()
        }
        .validated()
    }
    #[test]
    fn charge_recovery_snooze_and_device_identity() {
        let mut p = prefs();
        let mut a = Alerts::default();
        let data = |level: u64| serde_json::json!({"items":[{"key":"a".repeat(64),"connected":true,"level":level},{"key":"b".repeat(64),"connected":false,"level":1},{"key":"c".repeat(64),"connected":true,"level":null}]});
        assert!(a.instruments(&p, &data(0), 100).is_empty());
        let n = a.instruments(&p, &data(0), 200).pop().unwrap();
        assert_eq!(n.value, 0);
        let full = data(98);
        assert!(a.instruments(&p, &full, 300).is_empty());
        assert_eq!(a.resolved(), vec![n.id.clone()]);
        p.snoozed.insert(n.id.clone(), 1000);
        a.configure(&p, &p);
        assert!(a.instruments(&p, &data(10), 400).is_empty());
        assert!(a.instruments(&p, &data(10), 500).is_empty());
        assert_eq!(a.instruments(&p, &data(10), 1001).len(), 1);
    }
    #[test]
    fn confirmed_drive_health_and_explicit_model_limit() {
        let mut p = prefs();
        let mut a = Alerts::default();
        let data = serde_json::json!({"disks":[{"key":"f".repeat(64),"health":"Warning"},{"key":"c".repeat(64),"health":"Unknown"}],"temperatures":[{"key":"a".repeat(64),"value":89}]});
        assert!(a.instruments(&p, &data, 1).is_empty());
        let first = a.instruments(&p, &data, 2);
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].kind, "driveHealth");
        p.thresholds.insert("a".repeat(64), 85);
        assert!(a.instruments(&p, &data, 3).is_empty());
        assert_eq!(a.instruments(&p, &data, 4)[0].kind, "temperature");
    }
    #[test]
    fn individual_drive_temperature_does_not_clear_a_processor_alert() {
        let mut p = prefs();
        let mut a = Alerts::default();
        p.thresholds.insert("a".repeat(64), 75);
        p.thresholds.insert("b".repeat(64), 60);
        let sample = |temp: Option<u32>| serde_json::json!({"disks":[{"key":"b".repeat(64),"name":"Disk","temp":temp},{"key":"c".repeat(64),"temp":99}],"temperatures":[{"key":"a".repeat(64),"name":"CPU","value":80}]});
        assert!(a.instruments(&p, &sample(None), 1).is_empty());
        let cpu = a.instruments(&p, &sample(Some(62)), 2);
        assert_eq!(cpu.len(), 1);
        assert_eq!(cpu[0].drive, "CPU");
        let ssd = a.instruments(&p, &sample(Some(64)), 3);
        assert_eq!(ssd.len(), 1);
        assert_eq!(ssd[0].drive, "Disk");
        assert!(a.resolved().is_empty());
        assert!(a.instruments(&p, &sample(Some(51)), 4).is_empty());
        assert_eq!(a.resolved(), vec![ssd[0].id.clone()]);
    }
    #[test]
    fn same_letter_different_device_and_repeated_low_battery() {
        let p = prefs();
        let mut a = Alerts::default();
        let disk = |id: &str| Source {
            id: id.into(),
            drive: "F:/".into(),
            root: "F:/".into(),
            name: "disk".into(),
            removable: true,
            system: false,
            folder: false,
            readonly: false,
            free: 1,
            total: 500,
            fingerprint: id.into(),
        };
        assert!(a.storage(&p, &[disk("first")], 100).is_empty());
        let event = a.storage(&p, &[disk("second")], 200);
        assert_eq!(event[0].kind, "external");
        assert_eq!(event[0].target, "second");
        assert!(a.storage(&p, &[disk("second")], 300).is_empty());
        assert_eq!(a.storage(&p, &[disk("second")], 400)[0].kind, "externalLow");
        let mut s = Sample {
            timestamp: 2000,
            battery: Some(crate::monitor::Power {
                ac: Some(false),
                percent: Some(12),
                ..Default::default()
            }),
            ..Default::default()
        };
        a.evaluate(&p, &s, &[]);
        a.evaluate(&p, &s, &[]);
        assert_eq!(a.evaluate(&p, &s, &[])[0].kind, "battery");
        s.battery.as_mut().unwrap().ac = Some(true);
        a.evaluate(&p, &s, &[]);
        assert!(a.resolved().contains(&identity("battery", "")));
    }
}
