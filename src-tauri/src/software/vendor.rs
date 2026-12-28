// Fixed vendor update routes. User-provided command lines, package URLs and
// registry strings never supply executable arguments or shell instructions.
use super::{removal, Product, Rules, CHANGED, UNAVAILABLE};
use std::path::Path;
#[cfg(windows)]
const UNSIGNED: &str = "Windows не подтвердила подпись издателя. Программа не запущена.";
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Vendor {
    Chrome,
    Edge,
}
impl Vendor {
    fn id(self) -> &'static str {
        match self {
            Self::Chrome => "Google.Chrome",
            Self::Edge => "Microsoft.Edge",
        }
    }
    #[cfg(any(windows, test))]
    fn signer(self) -> &'static str {
        match self {
            Self::Chrome => "Google LLC",
            Self::Edge => "Microsoft Corporation",
        }
    }
    #[cfg(windows)]
    fn page(self) -> &'static str {
        match self {
            Self::Chrome => "chrome://settings/help",
            Self::Edge => "edge://settings/help",
        }
    }
    #[cfg(any(windows, test))]
    fn accepts(self, info: &serde_json::Value, version: &str) -> bool {
        if version.is_empty() || info["version"].as_str() != Some(version) {
            return false;
        }
        info["valid"].as_bool() == Some(true)
            && info["publisher"].as_str() == Some(self.signer())
            && info["binary"].as_str().is_some_and(|s| {
                s.eq_ignore_ascii_case(match self {
                    Self::Chrome => "chrome.exe",
                    Self::Edge => "msedge.exe",
                })
            })
    }
}
fn profile(name: &str, publisher: &str, exe: &Path) -> Option<Vendor> {
    let owner = publisher.trim();
    let name = name.trim();
    let file = exe.file_name()?.to_str()?;
    match (name, owner) {
        ("Google Chrome", "Google LLC") if file.eq_ignore_ascii_case("chrome.exe") => {
            Some(Vendor::Chrome)
        }
        ("Microsoft Edge", "Microsoft Corporation") if file.eq_ignore_ascii_case("msedge.exe") => {
            Some(Vendor::Edge)
        }
        _ => None,
    }
}
pub fn route(app: &Product) -> Option<&'static str> {
    if !app.block.is_empty() || app.version.is_empty() {
        return None;
    }
    Some(profile(&app.name, &app.publisher, app.icon_target()?)?.id())
}
pub fn open(
    id: &str,
    version: &str,
    rules: &Rules,
    offered: &[crate::winget::Package],
) -> Result<(), String> {
    let applications = removal::inventory()?;
    let item = applications
        .iter()
        .find(|p| p.id == id && p.version == version)
        .ok_or(CHANGED)?;
    let dir = item.registered_folder();
    let exe = item.icon_target().ok_or(UNAVAILABLE)?;
    let vendor = profile(&item.name, &item.publisher, exe).ok_or(UNAVAILABLE)?;
    if route(item).is_none()
        || removal::shared(&dir, item, &applications)
        || rules.intersects(&dir)
        || rules.product(id, &item.name)
        || rules
            .list()
            .iter()
            .any(|r| r.product.as_deref() == Some(vendor.id()))
        || offered.iter().any(|entry| {
            entry.id == vendor.id() && entry.source == "winget" && entry.installed == version
        })
    {
        return Err(UNAVAILABLE.into());
    }
    #[cfg(windows)]
    {
        use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt, process::Command};
        use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;
        // Hold the image read-only across both verification and process creation.
        let lease = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(exe)
            .map_err(|_| UNAVAILABLE)?;
        let key = crate::physical(&lease).map_err(|_| UNAVAILABLE)?;
        let input =
            serde_json::to_vec(&serde_json::json!({"path":exe})).map_err(|_| UNAVAILABLE)?;
        let proof = crate::native::query_input(include_str!("vendor.ps1"), 20, Some(input))
            .map_err(|_| UNSIGNED)?;
        if !vendor.accepts(&proof, version)
            || !crate::valid(exe)
            || removal::file_identity(exe) != Some(key)
        {
            return Err(UNSIGNED.into());
        }
        Command::new(exe)
            .arg(vendor.page())
            .current_dir(&dir)
            .spawn()
            .map_err(|_| UNAVAILABLE)?;
        drop(lease);
        Ok(())
    }
    #[cfg(not(windows))]
    Err(UNAVAILABLE.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_browser_identity_and_valid_publisher_required() {
        let chrome = Path::new("Chrome.exe");
        assert_eq!(
            profile("Google Chrome", "Google LLC", chrome),
            Some(Vendor::Chrome)
        );
        assert_eq!(
            profile("Google Chrome", "Google Chrome Support", chrome),
            None
        );
        assert_eq!(
            profile("Google Chrome", "Google LLC", Path::new("Update.exe")),
            None
        );
        let mut payload = serde_json::json!({"valid":true,"publisher":"Google LLC","binary":"chrome.exe","version":"141.1"});
        assert!(Vendor::Chrome.accepts(&payload, "141.1"));
        assert!(!Vendor::Chrome.accepts(&payload, "140.2"));
        assert!(!Vendor::Edge.accepts(&payload, "141.1"));
        payload["valid"] = false.into();
        assert!(!Vendor::Chrome.accepts(&payload, "141.1"));
        assert!(!Vendor::Chrome.accepts(&serde_json::Value::Null, "141.1"));
    }
}
