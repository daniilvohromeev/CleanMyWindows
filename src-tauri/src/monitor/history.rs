use crate::{protection::Rules, valid};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{Read, Write},
    path::PathBuf,
};
const DAY: u64 = 86400000;
const MAX: u64 = 2 * 1024 * 1024;
const ERROR: &str = "Не удалось сохранить локальные показатели";
fn folder() -> Result<PathBuf, String> {
    Ok(Rules::config()?.with_file_name("Monitor"))
}
fn read<T: for<'de> Deserialize<'de> + Default>(name: &str) -> T {
    let Ok(path) = folder().map(|p| p.join(name)) else {
        return T::default();
    };
    if !valid(&path) || !path.is_file() {
        return T::default();
    }
    let Ok(file) = File::open(path) else {
        return T::default();
    };
    let mut bytes = Vec::new();
    if file.take(MAX + 1).read_to_end(&mut bytes).is_err() || bytes.len() as u64 > MAX {
        return T::default();
    }
    serde_json::from_slice(&bytes).unwrap_or_default()
}
fn write(name: &str, value: &impl Serialize) -> Result<(), String> {
    let dir = folder()?;
    fs::create_dir_all(&dir).map_err(|_| ERROR)?;
    if !valid(&dir) {
        return Err(ERROR.into());
    }
    let file = dir.join(name);
    let data = serde_json::to_vec(value).map_err(|_| ERROR)?;
    if data.len() as u64 > MAX {
        return Err(ERROR.into());
    }
    let tmp = dir.join(format!("write-{}.tmp", crate::now()));
    let mut f = File::create_new(&tmp).map_err(|_| ERROR)?;
    let result = f.write_all(&data).and_then(|_| f.sync_all()).and_then(|_| {
        drop(f);
        fs::rename(&tmp, file)
    });
    if result.is_err() {
        let _ = fs::remove_file(tmp);
        return Err(ERROR.into());
    }
    Ok(())
}
pub fn clear() -> Result<(), String> {
    let p = folder()?.join("hardware.json");
    if p.try_exists().map_err(|_| ERROR)? {
        if !valid(&p) || !p.is_file() {
            return Err(ERROR.into());
        }
        fs::remove_file(p).map_err(|_| ERROR)?
    }
    Ok(())
}
pub(super) fn key_ok(key: &str) -> bool {
    key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit())
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Reading {
    pub t: u64,
    pub v: f64,
}
#[derive(Default, Serialize, Deserialize)]
struct History(BTreeMap<String, Vec<Reading>>);
impl History {
    fn sample(&mut self, data: &mut Value, enabled: bool, now: u64) {
        self.0.retain(|id, values| {
            values
                .retain(|point| point.t <= now && now - point.t <= 30 * DAY && point.v.is_finite());
            !values.is_empty() && key_ok(id)
        });
        for (field, metric) in [
            ("disks", "temp"),
            ("batteries", "health"),
            ("temperatures", "value"),
        ] {
            let Some(rows) = data[field].as_array_mut() else {
                continue;
            };
            for row in rows {
                let Some(key) = row["key"].as_str().filter(|s| key_ok(s)).map(str::to_owned) else {
                    continue;
                };
                let Some(value) = row[metric].as_f64().filter(|v| v.is_finite()) else {
                    continue;
                };
                if !self.0.contains_key(&key) && self.0.len() >= 64 {
                    continue;
                }
                let entries = self.0.entry(key).or_default();
                if enabled {
                    let interval = if field == "batteries" { DAY } else { 600000 };
                    if entries
                        .last()
                        .is_none_or(|p| now.saturating_sub(p.t) >= interval)
                    {
                        entries.push(Reading { t: now, v: value });
                    }
                    if entries.len() > 288 {
                        entries.drain(..entries.len() - 288);
                    }
                }
                row["history"] = serde_json::to_value(entries).unwrap_or_default();
            }
        }
    }
}
pub fn annotate(data: &mut Value, enabled: bool) -> Result<(), String> {
    let mut history: History = read("hardware.json");
    history.sample(data, enabled, crate::now() / 1_000_000);
    if enabled {
        write("hardware.json", &history)?
    }
    Ok(())
}
pub(super) fn load_times() -> std::collections::HashMap<String, u64> {
    let mut times: std::collections::HashMap<String, u64> = read("notifications.json");
    let now = crate::now() / 1_000_000;
    times.retain(|k, t| key_ok(k) && *t <= now && now.saturating_sub(*t) < 90 * DAY);
    times
}
pub(super) fn remember(times: &std::collections::HashMap<String, u64>) -> Result<(), String> {
    write("notifications.json", times)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn history_is_opt_in_aggregated_and_bounded() {
        let mut h = History::default();
        let mut j = serde_json::json!({"disks":[{"key":"d".repeat(64),"temp":33,"name":"private"}],"batteries":[{"key":"b".repeat(64),"health":85}],"temperatures":[{"key":"","value":23}]});
        h.sample(&mut j, false, 0);
        assert_eq!(j["disks"][0]["history"], serde_json::json!([]));
        for n in 0..305 {
            h.sample(&mut j, true, n * 600_000)
        }
        assert_eq!(j["disks"][0]["history"].as_array().unwrap().len(), 288);
        assert_eq!(j["batteries"][0]["history"].as_array().unwrap().len(), 3);
        assert!(!serde_json::to_string(&h).unwrap().contains("private"));
        h.sample(&mut j, false, 100 * DAY);
        assert!(j["batteries"][0]["history"].as_array().unwrap().is_empty())
    }
}
