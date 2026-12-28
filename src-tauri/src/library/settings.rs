use super::{bytes, stamp, valid, Asset, Inventory, Rules, STALE};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const LIMIT: u64 = 1024 * 1024;
#[derive(Serialize, Default)]
pub struct Check {
    pub line: Option<usize>,
    pub column: Option<usize>,
    pub versions: Vec<Revision>,
    pub partial: bool,
    pub editor: bool,
}
#[derive(Serialize)]
pub struct Revision {
    pub time: u64,
    pub bytes: u64,
}

// Mask only comments outside quoted strings. Retain the original byte offsets
// and line breaks so a reported syntax position belongs to the source file.
fn jsonc(input: &[u8]) -> Option<Vec<u8>> {
    let mut buffer = input.to_vec();
    let mut at = 0;
    let mut quote = false;
    let mut pending = None;
    let mut previous = None;
    while at < buffer.len() {
        let ch = buffer[at];
        if quote {
            if ch == b'\\' {
                at += 2;
                continue;
            }
            if ch == b'"' {
                quote = false;
            }
        } else if ch == b'/' && buffer.get(at + 1) == Some(&b'/') {
            while at < buffer.len() && !matches!(buffer[at], b'\r' | b'\n') {
                buffer[at] = b' ';
                at += 1;
            }
            continue;
        } else if ch == b'/' && buffer.get(at + 1) == Some(&b'*') {
            let start = at;
            at += 2;
            while at + 1 < buffer.len() && buffer[at..at + 2] != *b"*/" {
                at += 1;
            }
            if at + 1 >= buffer.len() {
                return None;
            }
            at += 2;
            for x in &mut buffer[start..at] {
                if !matches!(*x, b'\r' | b'\n') {
                    *x = b' ';
                }
            }
            continue;
        } else if !ch.is_ascii_whitespace() {
            if matches!(ch, b'}' | b']') {
                if let Some(idx) = pending.take() {
                    buffer[idx] = b' ';
                }
            }
            pending = if ch == b',' && !matches!(previous, None | Some(b'{' | b'[' | b',' | b':')) {
                Some(at)
            } else {
                None
            };
            quote = ch == b'"';
            previous = Some(ch);
        }
        at += 1;
    }
    Some(buffer)
}

fn inspect(bytes: &[u8], comments: bool) -> (&'static str, Option<(usize, usize)>) {
    let input = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    if std::str::from_utf8(input).is_err() {
        return ("foreign", None);
    }
    let cleaned;
    let parsed = if comments {
        let Some(data) = jsonc(input) else {
            return ("damaged", None);
        };
        cleaned = data;
        cleaned.as_slice()
    } else {
        input
    };
    match serde_json::from_slice::<serde_json::Value>(parsed) {
        Ok(v) if v.is_object() => ("valid", None),
        Ok(_) => ("foreign", None),
        Err(e) if parsed.iter().find(|c| !c.is_ascii_whitespace()) == Some(&b'{') => {
            ("damaged", Some((e.line(), e.column())))
        }
        Err(_) => ("foreign", None),
    }
}
pub(super) fn valid_schema(bytes: &[u8], comments: bool) -> &'static str {
    inspect(bytes, comments).0
}

impl Asset {
    pub fn location(&self, rules: &Rules) -> Result<PathBuf, String> {
        let path = &self.path;
        if !crate::protection::local_path(path)
            || rules.covers(path)
            || !valid(path)
            || self.identity.is_none()
            || crate::removal::file_identity(path) != self.identity
        {
            return Err(STALE.into());
        }
        let meta = path.metadata().map_err(|_| STALE)?;
        if meta.is_dir() && matches!(self.status.as_str(), "backup" | "latest" | "incomplete") {
            return Ok(path.to_owned());
        }
        if !meta.is_file() || meta.len() != self.bytes || stamp(&meta) != Some(self.modified) {
            return Err(STALE.into());
        }
        Ok(path.parent().ok_or(STALE)?.to_owned())
    }
    pub fn diagnose(&self, rules: &Rules, stop: &AtomicBool) -> Result<Check, String> {
        let dir = self.location(rules)?;
        if !matches!(self.status.as_str(), "damaged" | "foreign" | "valid")
            || self.name != "settings.json"
        {
            return Err(STALE.into());
        }
        let file = bytes(&self.path, LIMIT).ok_or(STALE)?;
        let editor = self.owner != "Discord";
        let (state, issue) = inspect(&file, editor);
        if state != self.status {
            return Err(STALE.into());
        }
        let mut result = Check {
            editor,
            line: issue.map(|p| p.0),
            column: issue.map(|p| p.1),
            ..Default::default()
        };
        if editor {
            revisions(&mut result, &dir.join("History"), &self.path, rules, stop)?;
        }
        self.location(rules)?;
        Ok(result)
    }
}
fn revisions(
    result: &mut Check,
    root: &Path,
    path: &Path,
    rules: &Rules,
    stop: &AtomicBool,
) -> Result<(), String> {
    let mut inventory = Inventory::default();
    let expected = crate::protection::normalized(path);
    inventory.versions(root, "", rules, stop)?;
    result.partial = inventory.skipped > 0 || inventory.limited;
    for row in inventory.rows {
        if row
            .document
            .as_ref()
            .is_none_or(|d| crate::protection::normalized(d) != expected)
        {
            continue;
        }
        if stop.load(std::sync::atomic::Ordering::Relaxed) {
            return Err(super::STOP.into());
        }
        if result.versions.len() >= 100 {
            result.partial = true;
            break;
        }
        let Some(time) = row.time else {
            result.partial = true;
            continue;
        };
        let Some(data) = bytes(&row.path, LIMIT) else {
            result.partial = true;
            continue;
        };
        if valid_schema(&data, true) == "valid" {
            result.versions.push(Revision {
                time,
                bytes: row.bytes,
            });
        }
    }
    result.versions.sort_by_key(|r| std::cmp::Reverse(r.time));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn comment_syntax_and_bad_data_remain_distinguishable() {
        let input = br#"{
           // detail
           "a": "https://example.test/a/*b*/",
           "b": [0,1,], /* editor */
           "quote": "\"//",
        }"#;
        assert_eq!(inspect(input, true).0, "valid");
        assert_eq!(inspect(input, false).0, "damaged");
        assert_eq!(inspect(b"{}\n", true).0, "valid");
        assert_eq!(inspect(b"{,}", true).0, "damaged");
        assert_eq!(inspect(br#"{"a":[1,,]}"#, true).0, "damaged");
        assert_eq!(inspect(b"/*unknown", true).0, "damaged");
        assert_eq!(inspect(b"[1,2,]", true).0, "foreign");
        assert_eq!(inspect(b"\xff\x01", true).0, "foreign");
        let bad = inspect(b"{\n// comment\n\"a\": }\n", true);
        assert_eq!(bad.1.unwrap().0, 3);
    }
    #[test]
    fn only_a_valid_snapshot_of_the_exact_settings_file_is_listed() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let editor = base.join("Code/User");
        let file = editor.join("settings.json");
        fs::create_dir_all(&editor).unwrap();
        fs::write(&file, b"{broken").unwrap();
        for (key, document, bytes) in [
            ("same", file.clone(), "{\"sample\":\"hidden-value\"}"),
            ("damaged", file.clone(), "{error"),
            ("other", base.join("other/settings.json"), "{}"),
        ] {
            let history = editor.join("History").join(key);
            fs::create_dir_all(&history).unwrap();
            let url = tauri::Url::from_file_path(&document).unwrap();
            let index = serde_json::json!({"entries":[{"id":"sample.json","timestamp":1234}],"resource":url.as_str()});
            fs::write(history.join("entries.json"), index.to_string()).unwrap();
            fs::write(history.join("sample.json"), bytes).unwrap();
        }
        let mut inventory = Inventory::default();
        let rules = Rules::default();
        inventory.settings(&base, &rules);
        let sample = &inventory.rows[0];
        let result = sample.diagnose(&rules, &AtomicBool::new(false)).unwrap();
        assert_eq!(result.versions.len(), 1);
        assert!(!serde_json::to_string(&result)
            .unwrap()
            .contains("hidden-value"));
        assert_eq!(fs::read(&file).unwrap(), b"{broken");
        fs::write(&file, b"{}").unwrap();
        assert!(sample.location(&rules).is_err());
    }
}
