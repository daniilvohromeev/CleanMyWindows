// On-demand samples. No webhook, network requests or packet data. Network
// throughput is derived from Windows interface counters, one delta at a time.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
#[derive(Clone, Serialize, Default)]
pub struct Power {
    pub percent: Option<u8>,
    pub charging: bool,
    pub ac: Option<bool>,
    pub remaining: Option<u32>,
}
#[derive(Clone, Serialize, Default)]
pub struct Sample {
    pub cpu: Option<f64>,
    pub gpu: Option<f64>,
    pub total: Option<u64>,
    pub available: Option<u64>,
    pub rx: Option<u64>,
    pub tx: Option<u64>,
    pub battery: Option<Power>,
    pub uptime: Option<u64>,
    pub timestamp: u64,
}

#[derive(Default)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Sampler {
    cpu: Option<(u64, u64)>,
    network: Option<(u64, Octets)>,
    last: Option<Sample>,
    #[cfg(windows)]
    gpu: Option<platform::Gpu>,
    #[cfg(windows)]
    attempted: bool,
}
#[cfg(any(windows, test))]
fn cpu_delta(previous: (u64, u64), current: (u64, u64)) -> Option<f64> {
    let idle = current.0.checked_sub(previous.0)?;
    let total = current.1.checked_sub(previous.1)?;
    if total == 0 || idle > total {
        return None;
    }
    Some((total - idle) as f64 * 100.0 / total as f64)
}
type Octets = HashMap<u32, (u64, u64)>;
#[cfg(any(windows, test))]
fn speeds(before: &Octets, after: &Octets, elapsed: u64) -> Option<(u64, u64)> {
    if !(300..=120_000).contains(&elapsed) {
        return None;
    }
    let mut matched = false;
    let (mut rx, mut tx) = (0u64, 0u64);
    for (id, new) in after {
        let Some(old) = before.get(id) else { continue };
        if let (Some(d), Some(u)) = (new.0.checked_sub(old.0), new.1.checked_sub(old.1)) {
            matched = true;
            rx = rx.saturating_add(d);
            tx = tx.saturating_add(u)
        }
    }
    matched.then_some((
        rx.saturating_mul(1000) / elapsed,
        tx.saturating_mul(1000) / elapsed,
    ))
}
#[cfg(any(windows, test))]
fn busiest(values: impl IntoIterator<Item = (String, f64)>) -> Option<f64> {
    let mut load = HashMap::<String, f64>::new();
    for (name, value) in values {
        if !value.is_finite() || value < 0.0 {
            continue;
        }
        let Some((_, key)) = name.split_once("luid_") else {
            continue;
        };
        let engine = key.split('#').next().unwrap_or(key);
        *load.entry(engine.into()).or_default() += value;
    }
    load.into_values()
        .reduce(f64::max)
        .map(|p| p.clamp(0.0, 100.0))
}

impl Sampler {
    #[cfg(windows)]
    pub fn read(&mut self) -> Sample {
        let now = crate::now() / 1_000_000;
        if let Some(last) = &self.last {
            if now >= last.timestamp && now - last.timestamp < 850 {
                return last.clone();
            }
        }
        // A foreground view can reopen after hours of inactivity. Discard
        // old counters instead of interpreting them as a live rate.
        if self
            .last
            .as_ref()
            .is_some_and(|last| now < last.timestamp || now - last.timestamp > 120_000)
        {
            *self = Self::default();
        }
        let mut sample = Sample {
            timestamp: now,
            ..Default::default()
        };
        if let Some(cpu) = platform::cpu() {
            sample.cpu = self.cpu.replace(cpu).and_then(|old| cpu_delta(old, cpu));
        }
        if let Some(net) = platform::network() {
            if let Some((last, prev)) = &self.network {
                if let Some((rx, tx)) = speeds(prev, &net, now.saturating_sub(*last)) {
                    sample.rx = Some(rx);
                    sample.tx = Some(tx)
                }
            }
            self.network = Some((now, net))
        }
        if !self.attempted {
            self.gpu = platform::Gpu::open();
            self.attempted = true;
        }
        sample.gpu = self.gpu.as_ref().and_then(|gpu| gpu.read());
        platform::system(&mut sample);
        self.last = Some(sample.clone());
        sample
    }
    #[cfg(not(windows))]
    pub fn read(&mut self) -> Sample {
        Sample {
            timestamp: crate::now() / 1_000_000,
            ..Default::default()
        }
    }
}
#[cfg(windows)]
mod platform {
    use super::*;
    use std::{
        mem::{size_of, zeroed},
        ptr::{null, null_mut},
    };
    use windows_sys::Win32::{
        Foundation::FILETIME,
        NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp},
        System::{Performance::*, Power::*, SystemInformation::*, Threading::GetSystemTimes},
    };
    pub fn system(s: &mut Sample) {
        unsafe {
            let mut m: MEMORYSTATUSEX = zeroed();
            m.dwLength = size_of::<MEMORYSTATUSEX>() as u32;
            if GlobalMemoryStatusEx(&mut m) != 0 && m.ullTotalPhys != 0 {
                s.total = Some(m.ullTotalPhys);
                s.available = Some(m.ullAvailPhys)
            }
            let mut power: SYSTEM_POWER_STATUS = zeroed();
            if GetSystemPowerStatus(&mut power) != 0
                && power.BatteryFlag != 255
                && power.BatteryFlag & 128 == 0
            {
                s.battery = Some(Power {
                    percent: (power.BatteryLifePercent <= 100).then_some(power.BatteryLifePercent),
                    charging: power.BatteryFlag & 8 != 0,
                    ac: (power.ACLineStatus <= 1).then_some(power.ACLineStatus == 1),
                    remaining: (power.BatteryLifeTime != u32::MAX).then_some(power.BatteryLifeTime),
                })
            }
            s.uptime = Some(GetTickCount64() / 1000)
        }
    }
    pub fn cpu() -> Option<(u64, u64)> {
        let t = |v: FILETIME| ((v.dwHighDateTime as u64) << 32) | v.dwLowDateTime as u64;
        unsafe {
            let (mut idle, mut kernel, mut user) = (zeroed(), zeroed(), zeroed());
            if GetSystemTimes(&mut idle, &mut kernel, &mut user) == 0 {
                return None;
            }
            Some((t(idle), t(kernel) + t(user)))
        }
    }
    pub fn network() -> Option<Octets> {
        unsafe {
            let mut ptr = null_mut();
            if GetIfTable2(&mut ptr) != 0 || ptr.is_null() {
                return None;
            }
            let mut data = HashMap::new();
            for entry in
                std::slice::from_raw_parts((*ptr).Table.as_ptr(), (*ptr).NumEntries as usize)
            {
                if entry.OperStatus != IfOperStatusUp
                    || matches!(entry.Type, IF_TYPE_SOFTWARE_LOOPBACK | IF_TYPE_TUNNEL)
                    || entry.InterfaceAndOperStatusFlags._bitfield & 1 == 0
                {
                    continue;
                }
                data.insert(entry.InterfaceIndex, (entry.InOctets, entry.OutOctets));
            }
            FreeMibTable(ptr.cast());
            Some(data)
        }
    }
    // Handles are owned by one sampler and only used while holding its mutex.
    pub struct Gpu {
        query: usize,
        counter: usize,
    }
    impl Drop for Gpu {
        fn drop(&mut self) {
            unsafe {
                PdhCloseQuery(self.query as PDH_HQUERY);
            }
        }
    }
    impl Gpu {
        pub fn open() -> Option<Self> {
            unsafe {
                let mut query = null_mut();
                let mut counter = null_mut();
                if PdhOpenQueryW(null(), 0, &mut query) != 0 {
                    return None;
                }
                let path = windows_sys::core::w!(r"\GPU Engine(*)\Utilization Percentage");
                if PdhAddEnglishCounterW(query, path, 0, &mut counter) != 0 {
                    PdhCloseQuery(query);
                    return None;
                }
                Some(Self {
                    query: query as usize,
                    counter: counter as usize,
                })
            }
        }
        pub fn read(&self) -> Option<f64> {
            unsafe {
                if PdhCollectQueryData(self.query as _) != 0 {
                    return None;
                }
                let (mut len, mut count) = (0, 0);
                if PdhGetFormattedCounterArrayW(
                    self.counter as _,
                    PDH_FMT_DOUBLE,
                    &mut len,
                    &mut count,
                    null_mut(),
                ) != PDH_MORE_DATA
                    || len > 8 * 1024 * 1024
                    || len == 0
                {
                    return None;
                }
                let mut storage = vec![0u64; (len as usize).div_ceil(8)];
                let ptr = storage.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
                if PdhGetFormattedCounterArrayW(
                    self.counter as _,
                    PDH_FMT_DOUBLE,
                    &mut len,
                    &mut count,
                    ptr,
                ) != 0
                    || count as usize * size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>() > storage.len() * 8
                {
                    return None;
                }
                let mut values = Vec::new();
                let start = ptr as usize;
                let end = start + storage.len() * 8;
                for item in std::slice::from_raw_parts(ptr, count as usize) {
                    if item.FmtValue.CStatus > 1 {
                        continue;
                    }
                    let name = item.szName as usize;
                    if name < start || name >= end || !name.is_multiple_of(2) {
                        continue;
                    }
                    let units =
                        std::slice::from_raw_parts(item.szName, ((end - name) / 2).min(500));
                    if let Some(n) = units.iter().position(|u| *u == 0) {
                        values.push((
                            String::from_utf16_lossy(&units[..n]),
                            item.FmtValue.Anonymous.doubleValue,
                        ))
                    }
                }
                busiest(values)
            }
        }
    }
}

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
}
impl Preferences {
    pub fn validated(mut self) -> Self {
        self.free_gb = self.free_gb.clamp(1, 200);
        self.memory_percent = self.memory_percent.clamp(70, 99);
        if !self.enabled {
            self.minimize = false;
            self.notify = false;
            self.remind = false;
            self.removed = false
        }
        self
    }
}
#[derive(Default)]
pub struct Alerts {
    active: HashMap<String, u8>,
    last: HashMap<String, u64>,
    installed: Option<HashSet<String>>,
    missing: HashSet<String>,
}
#[derive(Serialize, Clone, Debug)]
pub struct Notice {
    pub kind: String,
    pub drive: String,
    pub value: u64,
    pub timestamp: u64,
}

impl Alerts {
    pub fn configure(&mut self, prev: &Preferences, p: &Preferences) {
        if !p.enabled {
            *self = Self::default();
            return;
        }
        if !p.removed || !prev.removed {
            self.installed = None;
            self.missing.clear();
        }
        if prev.memory_percent != p.memory_percent || prev.free_gb != p.free_gb {
            self.active.clear();
        }
    }

    fn allow(&mut self, id: &str, now: u64, cooldown: u64) -> bool {
        if self
            .last
            .get(id)
            .is_some_and(|t| now.saturating_sub(*t) < cooldown)
        {
            return false;
        }
        self.last.insert(id.into(), now);
        true
    }
    pub fn evaluate(
        &mut self,
        p: &Preferences,
        s: &Sample,
        drives: &[crate::volumes::Source],
    ) -> Vec<Notice> {
        let now = s.timestamp;
        let mut out = Vec::new();
        if !p.enabled {
            return out;
        }
        let mut metrics = Vec::<(&str, String, u64, bool)>::new();
        if let (true, Some(total), Some(available)) = (p.notify, s.total, s.available) {
            if let Some(used) = total
                .saturating_sub(available)
                .saturating_mul(100)
                .checked_div(total)
            {
                metrics.push((
                    "memory",
                    String::new(),
                    used,
                    used >= p.memory_percent as u64,
                ))
            }
        }
        for d in drives
            .iter()
            .filter(|v| !v.folder && !v.removable && v.total > 0)
        {
            metrics.push((
                "disk",
                d.drive.display().to_string(),
                d.free,
                d.free < (p.free_gb as u64) * 1024 * 1024 * 1024,
            ))
        }
        for (kind, drive, value, bad) in metrics {
            let id = format!("{kind}-{drive}");
            let seq = self.active.entry(id.clone()).or_default();
            *seq = if bad { seq.saturating_add(1) } else { 0 };
            if *seq >= 3 && self.allow(&id, now, 6 * 3_600_000) {
                out.push(Notice {
                    kind: kind.into(),
                    drive,
                    value,
                    timestamp: now,
                })
            }
        }
        if p.remind
            && p.last_scan > 0
            && now.saturating_sub(p.last_scan) > 7 * 86_400_000
            && self.allow("remind", now, 7 * 86_400_000)
        {
            out.push(Notice {
                kind: "remind".into(),
                value: 0,
                drive: String::new(),
                timestamp: now,
            })
        }
        out
    }
    // Require two consecutive observations before reporting a missing app.
    pub fn observe(&mut self, apps: HashSet<String>, now: u64) -> Option<Notice> {
        if apps.is_empty() {
            return None;
        }
        let prev = self.installed.replace(apps.clone())?;
        let gone = prev.difference(&apps).cloned().collect::<HashSet<_>>();
        let count = self.missing.difference(&apps).count() as u64;
        self.missing = gone;
        (count > 0 && self.allow("removed", now, 3_600_000)).then_some(Notice {
            kind: "removed".into(),
            drive: String::new(),
            value: count,
            timestamp: now,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn native_sample_allows_missing_counters_and_reuses_recent_data() {
        let mut sampler = Sampler::default();
        let first = sampler.read();
        assert!(first.timestamp > 0);
        assert!(first.cpu.is_none() && first.rx.is_none() && first.tx.is_none());
        let next = sampler.read();
        assert!(next.timestamp >= first.timestamp);
        std::thread::sleep(std::time::Duration::from_millis(940));
        let current = sampler.read();
        assert!(current.timestamp > first.timestamp);
        for n in [current.cpu, current.gpu].into_iter().flatten() {
            assert!((0.0..=100.0).contains(&n));
        }
        if let (Some(a), Some(t)) = (current.available, current.total) {
            assert!(a <= t);
        }
    }
    #[test]
    fn settings_bound_thresholds_and_disable_background_work() {
        let p = Preferences {
            enabled: false,
            minimize: true,
            notify: true,
            remind: true,
            removed: true,
            free_gb: u32::MAX,
            memory_percent: 9,
            ..Default::default()
        }
        .validated();
        assert!(!p.minimize && !p.notify && !p.remind && !p.removed);
        assert_eq!((p.free_gb, p.memory_percent), (200, 70));
        let mut a = Alerts::default();
        let current = Preferences {
            enabled: true,
            remind: true,
            ..p.clone()
        };
        let s = Sample {
            timestamp: 8 * 86_400_000,
            ..Default::default()
        };
        assert!(a.evaluate(&current, &s, &[]).is_empty());
        let previous = Preferences {
            last_scan: 1000,
            ..current.clone()
        };
        assert_eq!(a.evaluate(&previous, &s, &[])[0].kind, "remind");
        assert!(a.evaluate(&previous, &s, &[]).is_empty());
        a.configure(&previous, &p);
        assert!(a.installed.is_none() && a.last.is_empty());
    }
    #[test]
    fn network_reset_cpu_deltas_and_gpu_engines() {
        assert_eq!(cpu_delta((50, 500), (100, 700)), Some(75.0));
        assert_eq!(cpu_delta((90, 0), (1, 3)), None);
        let before = HashMap::from([(1, (500, 400)), (2, (60, 120))]);
        let after = HashMap::from([(1, (2500, 1400)), (2, (5, 10)), (3, (10000, 400))]);
        assert_eq!(speeds(&before, &after, 2000), Some((1000, 500)));
        assert_eq!(speeds(&before, &after, 0), None);
        assert_eq!(
            busiest([
                ("pid_a_luid_0_eng_0".into(), 24.0),
                ("pid_b_luid_0_eng_0".into(), 28.0),
                ("pid_a_luid_0_eng_1".into(), 40.0)
            ]),
            Some(52.0)
        );
    }
    #[test]
    fn sustained_only_and_cooldown() {
        let mut alerts = Alerts::default();
        let p = Preferences {
            enabled: true,
            memory_percent: 85,
            notify: true,
            ..Default::default()
        };
        let mut s = Sample {
            timestamp: 900000000,
            total: Some(100),
            available: Some(10),
            ..Default::default()
        };
        assert!(alerts.evaluate(&p, &s, &[]).is_empty());
        assert!(alerts.evaluate(&p, &s, &[]).is_empty());
        assert_eq!(alerts.evaluate(&p, &s, &[])[0].kind, "memory");
        assert!(alerts.evaluate(&p, &s, &[]).is_empty());
        s.timestamp += 7 * 3_600_000;
        assert_eq!(alerts.evaluate(&p, &s, &[]).len(), 1);
        assert!(alerts.evaluate(&Preferences::default(), &s, &[]).is_empty());
    }
    #[test]
    fn notices_require_confirmed_absence() {
        let mut a = Alerts::default();
        let ids = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<HashSet<_>>();
        assert!(a.observe(ids(&["A", "B"]), 10).is_none());
        assert!(a.observe(ids(&["A"]), 20).is_none());
        assert!(a.observe(ids(&["B", "A"]), 30).is_none());
        assert!(a.observe(ids(&["B"]), 40).is_none());
        assert_eq!(a.observe(ids(&["B"]), 50).unwrap().value, 1)
    }
}
