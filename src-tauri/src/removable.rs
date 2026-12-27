// Reviewed cleanup for a removable volume. Never traverse the drive or
// suggest arbitrary files by age alone. Match only a narrow Windows-style
// temporary name directly under the volume's Temp directory.
use crate::{
    now, ordinary,
    protection::Rules,
    stamp, upkeep, valid,
    volumes::{self, Source},
    Outcome,
};
use serde::Serialize;
use std::{collections::HashSet, fs, path::Path};
const CHANGED: &str = "Носитель или список файлов изменился. Повторите проверку.";
const PROTECTED: &str = "Это устройство нельзя безопасно извлечь из приложения";
#[cfg(windows)]
const BUSY: &str = "Устройство занято. Закройте открытые файлы и повторите попытку.";
#[derive(Clone, Serialize)]
pub struct File {
    id: String,
    name: String,
    size: u64,
    modified: u64,
    #[serde(skip)]
    identity: (u64, u64),
}
#[derive(Default, Serialize, Clone)]
pub struct Review {
    pub rows: Vec<File>,
    pub skipped: u32,
    #[serde(skip)]
    source: Option<Source>,
}
pub fn device(id: &str) -> Result<Source, String> {
    let v = volumes::resolve(id, &[])?;
    if v.folder || v.system || !v.removable || v.root != v.drive {
        return Err(CHANGED.into());
    }
    Ok(v)
}
fn allowed(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.strip_suffix(".tmp")
        .and_then(|base| {
            base.strip_prefix("tmp")
                .or_else(|| base.strip_prefix("~tmp"))
        })
        .is_some_and(|s| (4..=8).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit()))
}
fn project(dir: &Path) -> bool {
    for name in [
        ".git",
        ".vs",
        "package.json",
        "Cargo.toml",
        "pom.xml",
        "pyproject.toml",
        "CMakeLists.txt",
        "node_modules",
    ] {
        if dir.join(name).try_exists().unwrap_or(true) {
            return true;
        }
    }
    false
}
fn eligible(path: &Path, now: u64, rules: &Rules) -> Option<(u64, u64, (u64, u64))> {
    if !allowed(path.file_name()?.to_str()?) || !valid(path) || rules.covers(path) {
        return None;
    }
    let meta = fs::symlink_metadata(path).ok()?;
    let modified = stamp(&meta)?;
    if !ordinary(&meta)
        || !meta.is_file()
        || meta.permissions().readonly()
        || meta.len() == 0
        || now.saturating_sub(modified) < 30 * 86_400_000_000_000
    {
        return None;
    }
    let id = crate::removal::file_identity(path)?;
    Some((meta.len(), modified, id))
}
fn collect(root: &Path, rules: &Rules, now: u64) -> Result<Review, String> {
    let dir = root.join("Temp");
    let mut out = Review::default();
    if !dir.try_exists().map_err(|_| CHANGED)? {
        return Ok(out);
    }
    if !valid(&dir) || !dir.is_dir() || rules.covers(&dir) || project(&dir) || project(root) {
        out.skipped = 1;
        return Ok(out);
    }
    let entries = fs::read_dir(&dir).map_err(|_| CHANGED)?;
    for (i, entry) in entries.enumerate() {
        if i >= 10000 {
            out.skipped = out.skipped.saturating_add(1);
            break;
        }
        let Ok(f) = entry else {
            out.skipped += 1;
            continue;
        };
        if let Some((size, modified, identity)) = eligible(&f.path(), now, rules) {
            out.rows.push(File {
                id: format!("{now}-{i}"),
                name: f.file_name().to_string_lossy().to_string(),
                size,
                modified,
                identity,
            })
        } else {
            out.skipped += 1
        }
    }
    Ok(out)
}
impl Review {
    pub fn inspect(id: &str, rules: &Rules) -> Result<Self, String> {
        let source = device(id)?;
        source.writable()?;
        let mut list = collect(&source.root, rules, now())?;
        source.refresh()?;
        list.source = Some(source);
        Ok(list)
    }
    pub fn apply(
        &mut self,
        source: &str,
        ids: HashSet<String>,
        rules: &Rules,
    ) -> Result<Outcome, String> {
        let drive = self
            .source
            .as_ref()
            .filter(|v| v.id == source)
            .ok_or(CHANGED)?
            .refresh()?;
        drive.writable()?;
        if drive.system
            || !drive.removable
            || drive.folder
            || ids.is_empty()
            || self.rows.iter().filter(|r| ids.contains(&r.id)).count() != ids.len()
        {
            return Err(CHANGED.into());
        }
        let dir = drive.root.join("Temp");
        if !valid(&dir) || project(&dir) || project(&drive.root) {
            return Err(CHANGED.into());
        }
        let before = upkeep::Snapshot::capture(std::iter::once(drive.root.as_path()));
        let mut out = Outcome::default();
        for row in self.rows.iter().filter(|r| ids.contains(&r.id)) {
            let path = dir.join(&row.name);
            if drive.writable().is_ok()
                && eligible(&path, now(), rules) == Some((row.size, row.modified, row.identity))
                && delete(&path, row)
            {
                out.success.push(row.id.clone())
            } else {
                out.failed += 1;
                out.errors.insert(row.id.clone(), "changed");
            }
        }
        out.volumes = before.finish();
        *self = Self::default();
        Ok(out)
    }
}
#[cfg(windows)]
fn delete(path: &Path, row: &File) -> bool {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::*;
    let Ok(file) = fs::OpenOptions::new()
        .access_mode(DELETE | FILE_READ_ATTRIBUTES)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
    else {
        return false;
    };
    if !unchanged(&file, row) {
        return false;
    }
    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    let ok = unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileDispositionInfo,
            (&info as *const FILE_DISPOSITION_INFO).cast(),
            std::mem::size_of_val(&info) as u32,
        )
    };
    drop(file);
    ok != 0 && matches!(path.try_exists(), Ok(false))
}
#[cfg(any(test, windows))]
fn unchanged(file: &fs::File, row: &File) -> bool {
    crate::physical(file).ok() == Some(row.identity)
        && file.metadata().is_ok_and(|m| {
            ordinary(&m)
                && m.is_file()
                && !m.permissions().readonly()
                && stamp(&m) == Some(row.modified)
                && m.len() == row.size
        })
}
#[cfg(not(windows))]
fn delete(_: &Path, _: &File) -> bool {
    false
}
#[cfg(windows)]
fn handle(drive: &Path) -> Option<fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    let prefix = drive.to_str()?.get(..2)?;
    if !prefix.as_bytes()[0].is_ascii_alphabetic() || !prefix.ends_with(':') {
        return None;
    }
    fs::OpenOptions::new()
        .access_mode(0)
        .share_mode(7)
        .open(format!(r"\\.\{prefix}"))
        .ok()
}
#[cfg(windows)]
pub(crate) fn usb(drive: &Path) -> bool {
    use std::{mem::size_of, os::windows::io::AsRawHandle};
    use windows_sys::Win32::{
        Storage::FileSystem::BusTypeUsb,
        System::{Ioctl::*, IO::DeviceIoControl},
    };
    let Some(file) = handle(drive) else {
        return false;
    };
    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceProperty,
        QueryType: PropertyStandardQuery,
        ..Default::default()
    };
    let mut data = [0u32; 1024];
    let mut bytes = 0;
    let ok = unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            IOCTL_STORAGE_QUERY_PROPERTY,
            (&query as *const STORAGE_PROPERTY_QUERY).cast(),
            size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            data.as_mut_ptr().cast(),
            std::mem::size_of_val(&data) as u32,
            &mut bytes,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 || (bytes as usize) < size_of::<STORAGE_DEVICE_DESCRIPTOR>() {
        return false;
    }
    // Read just the bus type. Do not retain or expose vendor serials.
    let kind = unsafe {
        std::ptr::read_unaligned(
            data.as_ptr()
                .cast::<u8>()
                .add(std::mem::offset_of!(STORAGE_DEVICE_DESCRIPTOR, BusType))
                .cast::<i32>(),
        )
    };
    kind == BusTypeUsb
}
#[cfg(windows)]
pub fn eject(source: &Source, pnp: &str, number: u32) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::{
        Devices::DeviceAndDriverInstallation::*,
        System::{Ioctl::*, IO::DeviceIoControl},
    };
    let current = device(&source.id)?;
    if !current.removable
        || current.system
        || current.folder
        || current.root != source.root
        || !pnp.is_ascii()
        || pnp.len() > 200
        || !pnp.to_uppercase().starts_with("USBSTOR\\DISK")
            && !pnp.to_uppercase().starts_with("SCSI\\DISK")
        || pnp.contains('\0')
    {
        return Err(PROTECTED.into());
    }
    let file = handle(&current.drive).ok_or(PROTECTED)?;
    let mut actual = STORAGE_DEVICE_NUMBER::default();
    let mut bytes = 0;
    let ok = unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            IOCTL_STORAGE_GET_DEVICE_NUMBER,
            std::ptr::null(),
            0,
            (&mut actual as *mut STORAGE_DEVICE_NUMBER).cast(),
            std::mem::size_of_val(&actual) as u32,
            &mut bytes,
            std::ptr::null_mut(),
        )
    };
    drop(file);
    if ok == 0 || bytes as usize != std::mem::size_of_val(&actual) || actual.DeviceNumber != number
    {
        return Err(CHANGED.into());
    }
    let id: Vec<u16> = pnp.encode_utf16().chain(Some(0)).collect();
    unsafe {
        let (mut node, mut status, mut problem) = (0, 0, 0);
        if CM_Locate_DevNodeW(&mut node, id.as_ptr(), CM_LOCATE_DEVNODE_NORMAL) != CR_SUCCESS
            || CM_Get_DevNode_Status(&mut status, &mut problem, node, 0) != CR_SUCCESS
            || status & DN_REMOVABLE == 0
            || problem != 0
        {
            return Err(PROTECTED.into());
        }
        // Request only the exact disk node. Never climb to the parent hub or
        // force a dismount if Windows says a program is still using the drive.
        source.refresh()?;
        let mut veto = PNP_VetoTypeUnknown;
        let mut reason = [0u16; 520];
        let rc =
            CM_Request_Device_EjectW(node, &mut veto, reason.as_mut_ptr(), reason.len() as u32, 0);
        if rc != CR_SUCCESS {
            return Err(if rc == CR_REMOVE_VETOED {
                BUSY
            } else {
                PROTECTED
            }
            .into());
        }
    }
    Ok(())
}
#[cfg(not(windows))]
pub fn eject(_: &Source, _: &str, _: u32) -> Result<(), String> {
    Err(PROTECTED.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn narrow_names_age_depth_and_identity_only() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let dir = root.join("Temp");
        fs::create_dir_all(dir.join("Project")).unwrap();
        for file in [
            "tmp0FA1.tmp",
            "Project/tmp0FA1.tmp",
            "family.tmp",
            "tmp0FA1.tmp.doc",
            "file.sys",
        ] {
            fs::write(dir.join(file), b"test").unwrap();
        }
        let rules = Rules::default();
        let future = now() + 31 * 86_400_000_000_000;
        assert!(collect(&root, &rules, now()).unwrap().rows.is_empty());
        let review = collect(&root, &rules, future).unwrap();
        assert_eq!(review.rows.len(), 1);
        let sample = dir.join("tmp0FA1.tmp");
        assert!(unchanged(
            &fs::File::open(&sample).unwrap(),
            &review.rows[0]
        ));
        fs::write(sample, b"changed").unwrap();
        assert!(!unchanged(
            &fs::File::open(dir.join("tmp0FA1.tmp")).unwrap(),
            &review.rows[0]
        ));
        fs::write(dir.join("Cargo.toml"), b"[package]").unwrap();
        assert!(collect(&root, &rules, future).unwrap().rows.is_empty());
        assert!(Review::default()
            .apply("device", HashSet::new(), &rules)
            .is_err())
    }
}
