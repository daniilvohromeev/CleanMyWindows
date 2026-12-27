// The webview can select an enumerated id or launch a native folder picker.
// Bound roots are re-opened before use, not inferred from a drive letter.
use crate::{protection::local_path, valid};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
const MISSING: &str = "Диск или папка недоступны. Подключите устройство и повторите проверку.";
const REPLACED: &str = "Диск или выбранная папка изменились. Повторите анализ.";
const READ_ONLY: &str = "Том доступен только для чтения или его не удалось распознать.";

#[derive(Clone, Debug, Serialize)]
pub struct Source {
    pub id: String,
    pub root: PathBuf,
    pub drive: PathBuf,
    pub name: String,
    pub system: bool,
    pub folder: bool,
    pub removable: bool,
    pub readonly: bool,
    pub total: u64,
    pub free: u64,
    #[serde(skip)]
    pub fingerprint: String,
}
impl Source {
    pub fn capture(p: &Path) -> Result<Self, String> {
        if !local_path(p) {
            return Err(MISSING.into());
        }
        let mut device = platform::open(p).ok_or(MISSING)?;
        if !p.is_dir() || !valid(p) {
            return Err(MISSING.into());
        }
        let mut hash = Sha256::new();
        hash.update(device.fingerprint.as_bytes());
        hash.update(p.to_string_lossy().to_lowercase().as_bytes());
        device.id = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        Ok(device)
    }
    pub fn refresh(&self) -> Result<Self, String> {
        let new = Self::capture(&self.root)?;
        if new.id != self.id {
            return Err(REPLACED.into());
        }
        Ok(new)
    }
    pub fn writable(&self) -> Result<(), String> {
        if self.refresh()?.readonly || self.readonly {
            Err(READ_ONLY.into())
        } else {
            Ok(())
        }
    }
    pub fn policy_root(&self) -> &Path {
        &self.drive
    }
    pub fn inspect(&self) -> Option<&'static str> {
        self.readonly.then_some(READ_ONLY)
    }
}

pub fn list() -> Vec<Source> {
    platform::roots()
        .into_iter()
        .filter_map(|p| Source::capture(&p).ok())
        .collect()
}
pub fn select_dir() -> Result<Option<Source>, String> {
    #[cfg(windows)]
    {
        let selected = rfd::FileDialog::new().pick_folder();
        selected.map(|p| Source::capture(&p)).transpose()
    }
    #[cfg(not(windows))]
    Err("Требуется Windows".into())
}
pub fn resolve(id: &str, chosen: &[Source]) -> Result<Source, String> {
    if let Some(s) = chosen.iter().find(|x| x.id == id) {
        return s.refresh();
    }
    list()
        .into_iter()
        .find(|s| s.id == id)
        .ok_or_else(|| REPLACED.into())
}
pub fn space(path: &Path) -> Option<(u64, u64)> {
    platform::space(path)
}
pub fn allocated(path: &Path) -> Option<u64> {
    platform::allocated(path)
}
pub fn anchor(path: &Path) -> PathBuf {
    platform::anchor(path)
}
#[cfg(windows)]
mod platform {
    use super::*;
    use std::{
        os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::AsRawHandle},
        ptr::null_mut,
    };
    use windows_sys::Win32::Storage::FileSystem::*;
    fn wide(p: &Path) -> Vec<u16> {
        p.as_os_str().encode_wide().chain(Some(0)).collect()
    }
    fn text(s: &[u16]) -> String {
        String::from_utf16_lossy(&s[..s.iter().position(|v| *v == 0).unwrap_or(s.len())])
    }
    pub fn anchor(path: &Path) -> PathBuf {
        path.ancestors().last().unwrap_or(path).into()
    }
    pub fn roots() -> Vec<PathBuf> {
        let mask = unsafe { GetLogicalDrives() };
        (0..26)
            .filter(|i| mask & (1 << i) != 0)
            .map(|i| PathBuf::from(format!("{}:\\", (b'A' + i) as char)))
            .collect()
    }
    pub fn space(p: &Path) -> Option<(u64, u64)> {
        if !local_path(p) {
            return None;
        }
        let (mut free, mut total) = (0, 0);
        (unsafe { GetDiskFreeSpaceExW(wide(p).as_ptr(), &mut free, &mut total, null_mut()) } != 0)
            .then_some((free, total))
    }
    fn handle(p: &Path) -> Option<std::fs::File> {
        std::fs::OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(p)
            .ok()
    }
    pub fn allocated(p: &Path) -> Option<u64> {
        let file = handle(p)?;
        let mut info: FILE_STANDARD_INFO = unsafe { std::mem::zeroed() };
        if unsafe {
            GetFileInformationByHandleEx(
                file.as_raw_handle(),
                FileStandardInfo,
                (&mut info as *mut FILE_STANDARD_INFO).cast(),
                std::mem::size_of::<FILE_STANDARD_INFO>() as u32,
            )
        } == 0
        {
            return None;
        }
        if info.NumberOfLinks > 1 {
            return Some(0);
        }
        info.AllocationSize.try_into().ok()
    }
    pub fn open(path: &Path) -> Option<Source> {
        let drive = anchor(path);
        let root = wide(&drive);
        let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
        if !matches!(kind, 2 | 3) {
            return None;
        }
        let mut name = [0u16; 261];
        let mut guid = [0u16; 64];
        let (mut serial, mut flags) = (0, 0);
        let recognized = unsafe {
            GetVolumeInformationW(
                root.as_ptr(),
                name.as_mut_ptr(),
                name.len() as u32,
                &mut serial,
                null_mut(),
                &mut flags,
                null_mut(),
                0,
            )
        } != 0;
        let unique = unsafe {
            GetVolumeNameForVolumeMountPointW(root.as_ptr(), guid.as_mut_ptr(), guid.len() as u32)
        } != 0;
        let folder = path != drive;
        let identity = handle(path).and_then(|f| crate::physical(&f).ok());
        let readonly = !recognized
            || (!unique && serial == 0)
            || flags & 0x80000 != 0
            || (folder && identity.is_none());
        let fingerprint = format!("{}-{}-{:?}", text(&guid), serial, identity);
        let (free, total) = space(&drive)?;
        let system = crate::disk::system_root()
            .is_ok_and(|d| d.as_os_str().eq_ignore_ascii_case(drive.as_os_str()));
        let removable = kind == 2 || !system && crate::removable::usb(&drive);
        Some(Source {
            id: String::new(),
            root: path.into(),
            system,
            drive,
            name: text(&name),
            folder,
            removable,
            readonly,
            free,
            total,
            fingerprint,
        })
    }
}
#[cfg(not(windows))]
mod platform {
    use super::*;
    use std::os::unix::fs::MetadataExt;
    pub fn anchor(path: &Path) -> PathBuf {
        path.ancestors().last().unwrap().into()
    }
    pub fn roots() -> Vec<PathBuf> {
        vec![]
    }
    pub fn space(_: &Path) -> Option<(u64, u64)> {
        None
    }
    pub fn allocated(p: &Path) -> Option<u64> {
        let m = p.metadata().ok()?;
        Some(if m.nlink() > 1 { 0 } else { m.blocks() * 512 })
    }
    pub fn open(path: &Path) -> Option<Source> {
        let meta = path.metadata().ok()?;
        Some(Source {
            id: String::new(),
            root: path.into(),
            drive: anchor(path),
            name: "".into(),
            system: false,
            folder: true,
            removable: false,
            readonly: false,
            total: 0,
            free: 0,
            fingerprint: format!("{}-{}", meta.dev(), meta.ino()),
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switched_directory_invalidates_selection() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().canonicalize().unwrap();
        let p = root.join("selected");
        std::fs::create_dir(&p).unwrap();
        let s = Source::capture(&p).unwrap();
        assert!(s.refresh().is_ok());
        std::fs::rename(&p, root.join("first")).unwrap();
        assert!(s.refresh().is_err());
        std::fs::create_dir(&p).unwrap();
        assert!(s.refresh().is_err() || s.readonly);
        assert!(s.writable().is_err());
    }
    #[test]
    fn forged_id_cannot_be_a_path() {
        assert!(resolve("C:/Windows", &[]).is_err());
    }
}
