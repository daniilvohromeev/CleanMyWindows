use super::CHANGED;
use crate::{now, physical, protection::Rules, stamp, valid};
use serde::Serialize;
use std::{collections::HashSet, fs::File, io::Read, path::PathBuf};
use walkdir::WalkDir;
#[derive(Clone, Serialize, Default)]
pub struct Local {
    pub id: String,
    pub name: String,
    pub family: String,
    pub path: PathBuf,
    pub size: u64,
    pub quantization: String,
    pub parameters: String,
    pub active: bool,
    #[serde(skip)]
    #[cfg_attr(not(any(windows, test)), allow(dead_code))]
    identity: (u64, u64),
    #[serde(skip)]
    #[cfg_attr(not(any(windows, test)), allow(dead_code))]
    modified: u64,
}
#[derive(Clone, Default, Serialize)]
pub struct Inventory {
    pub models: Vec<Local>,
    pub skipped: usize,
    pub busy: bool,
}
fn blocked() -> bool {
    crate::cleanup::running().is_none_or(|names| {
        names.iter().any(|name| {
            matches!(
                name.as_str(),
                "lm studio.exe"
                    | "lmstudio.exe"
                    | "llmster.exe"
                    | "lms.exe"
                    | "llama-server.exe"
                    | "lms-inference.exe"
            )
        })
    })
}
fn bases() -> Vec<PathBuf> {
    dirs::home_dir()
        .map(|h| {
            vec![
                h.join(".lmstudio/models"),
                h.join(".cache/lm-studio/models"),
            ]
        })
        .unwrap_or_default()
}
fn header(file: &mut File) -> bool {
    let mut b = [0u8; 24];
    file.read_exact(&mut b).is_ok()
        && &b[0..4] == b"GGUF"
        && matches!(u32::from_le_bytes(b[4..8].try_into().unwrap()), 2 | 3)
        && u64::from_le_bytes(b[8..16].try_into().unwrap()) > 0
}
fn details(stem: &str) -> (String, String) {
    let mut quant = String::new();
    let mut params = String::new();
    for part in stem.to_uppercase().split(['-', '.', ' ']) {
        if [
            "Q2", "Q3", "Q4", "Q5", "Q6", "Q8", "IQ", "FP16", "BF16", "F16", "F32",
        ]
        .iter()
        .any(|p| part.starts_with(p))
        {
            quant = part.into()
        }
        if part.ends_with('B')
            && part.len() > 1
            && part[..part.len() - 1].bytes().all(|c| c.is_ascii_digit())
        {
            params = part.into()
        }
    }
    (quant, params)
}
fn scan(roots: &[PathBuf], busy: bool, rules: &Rules) -> Inventory {
    let mut out = Inventory {
        busy,
        ..Default::default()
    };
    let mut seen = HashSet::new();
    let epoch = now();
    for base in roots {
        if !valid(base) || rules.covers(base) {
            continue;
        }
        let mut walk = WalkDir::new(base)
            .max_depth(6)
            .follow_root_links(false)
            .follow_links(false)
            .into_iter();
        while let Some(entry) = walk.next() {
            let Ok(e) = entry else {
                out.skipped += 1;
                continue;
            };
            let p = e.path();
            if !valid(p) || rules.covers(p) {
                out.skipped += 1;
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            }
            if !e.file_type().is_file()
                || !p
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("gguf"))
            {
                continue;
            }
            let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
                out.skipped += 1;
                continue;
            };
            let Ok(mut file) = File::open(p) else {
                out.skipped += 1;
                continue;
            };
            let Ok(meta) = file.metadata() else {
                out.skipped += 1;
                continue;
            };
            let Some(modified) = stamp(&meta) else {
                out.skipped += 1;
                continue;
            };
            let Ok(key) = physical(&file) else {
                out.skipped += 1;
                continue;
            };
            if !header(&mut file) || !seen.insert(key) {
                out.skipped += 1;
                continue;
            }
            let (quantization, parameters) = details(name);
            let family = p
                .parent()
                .and_then(|v| v.file_name())
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let extra =
                name.to_lowercase().contains("-of-") || name.to_lowercase().contains("mmproj");
            let active = busy
                || extra
                || e.depth() != 3
                || meta.permissions().readonly()
                || rules.product("", "LM Studio");
            let id = format!("{epoch}-{}", out.models.len());
            out.models.push(Local {
                id,
                name: name.into(),
                family,
                path: p.into(),
                identity: key,
                size: meta.len(),
                modified,
                active,
                quantization,
                parameters,
            });
            if out.models.len() == 5000 {
                out.skipped += 1;
                return out;
            }
        }
    }
    out
}
pub fn list(rules: &Rules) -> Inventory {
    scan(&bases(), blocked(), rules)
}
impl Inventory {
    pub fn approved(&self, id: &str, rules: &Rules) -> Result<Local, String> {
        self.models
            .iter()
            .find(|m| {
                m.id == id
                    && !m.active
                    && !rules.intersects(&m.path)
                    && !rules.product("", "LM Studio")
            })
            .cloned()
            .ok_or_else(|| CHANGED.into())
    }
}
#[cfg(any(windows, test))]
fn unchanged(file: &mut File, model: &Local) -> bool {
    file.metadata().is_ok_and(|m| {
        m.is_file()
            && crate::ordinary(&m)
            && !m.permissions().readonly()
            && m.len() == model.size
            && stamp(&m) == Some(model.modified)
    }) && physical(file).ok() == Some(model.identity)
        && header(file)
}
pub fn remove(model: &Local, rules: &Rules) -> Result<(), String> {
    if model.active
        || blocked()
        || rules.intersects(&model.path)
        || rules.product("", "LM Studio")
        || !valid(&model.path)
        || !bases().iter().any(|b| {
            model
                .path
                .strip_prefix(b)
                .is_ok_and(|rel| rel.components().count() == 3)
        })
    {
        return Err(CHANGED.into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
        use windows_sys::Win32::Storage::FileSystem::{
            FileDispositionInfo, SetFileInformationByHandle, DELETE, FILE_DISPOSITION_INFO,
            FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ,
        };
        let mut file = std::fs::OpenOptions::new()
            .access_mode(DELETE | FILE_GENERIC_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(0)
            .open(&model.path)
            .map_err(|_| CHANGED)?;
        if !unchanged(&mut file, model) {
            return Err(CHANGED.into());
        }
        let choice = FILE_DISPOSITION_INFO { DeleteFile: true };
        let ok = unsafe {
            SetFileInformationByHandle(
                file.as_raw_handle(),
                FileDispositionInfo,
                (&choice as *const FILE_DISPOSITION_INFO).cast(),
                std::mem::size_of_val(&choice) as u32,
            )
        };
        drop(file);
        if ok == 0 || !matches!(model.path.try_exists(), Ok(false)) {
            return Err(CHANGED.into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err(CHANGED.into())
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn separate_variants_and_reject_running_or_replaced_files() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let folder = base.join("Publisher/Example-8B");
        fs::create_dir_all(&folder).unwrap();
        let mut header = Vec::from(b"GGUF");
        header.extend(3u32.to_le_bytes());
        header.extend(1u64.to_le_bytes());
        header.extend(0u64.to_le_bytes());
        for name in [
            "Example-8B-Q4_K_M.gguf",
            "Example-8B-Q8_0.gguf",
            "Example-8B-Q4-00001-of-00002.gguf",
        ] {
            fs::write(folder.join(name), &header).unwrap()
        }
        fs::write(folder.join("other.gguf"), b"unknown").unwrap();
        let run = |busy| scan(std::slice::from_ref(&base), busy, &Rules::default());
        let result = run(false);
        assert_eq!((result.models.len(), result.skipped), (3, 1));
        let model = result
            .models
            .iter()
            .find(|m| m.quantization == "Q4_K_M")
            .unwrap();
        assert_eq!(model.parameters, "8B");
        assert!(!model.active);
        assert_eq!(result.models.iter().filter(|m| m.active).count(), 1);
        assert!(run(true).models.iter().all(|m| m.active));
        assert!(result.approved("stale", &Rules::default()).is_err());
        let mut file = File::open(&model.path).unwrap();
        assert!(unchanged(&mut file, model));
        drop(file);
        fs::write(&model.path, b"new").unwrap();
        assert!(!unchanged(&mut File::open(&model.path).unwrap(), model))
    }
}
