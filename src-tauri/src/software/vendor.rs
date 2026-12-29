// Only map known product identities to a fixed WinGet package. No browser
// settings URL or executable is launched by this route.
use super::Product;
use std::path::Path;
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
        assert_eq!(Vendor::Chrome.id(), "Google.Chrome");
        assert_eq!(Vendor::Edge.id(), "Microsoft.Edge");
    }
}
