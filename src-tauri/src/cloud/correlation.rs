// Some sync engines publish neither a provider file ID nor a remote URL.
// Report a match only when BOTH values agree with the Graph response. A
// normalized filename, size or user-provided path is never a binding.
use crate::{protection::Rules, Item};
#[cfg(windows)]
fn properties(path: &std::path::Path) -> Option<(String, String)> {
    use windows::{
        core::HSTRING,
        Win32::{
            Foundation::PROPERTYKEY,
            Storage::EnhancedStorage::{
                PKEY_StorageProviderFileIdentifier, PKEY_StorageProviderFileRemoteUri,
            },
            System::Com::{
                CoInitializeEx, CoTaskMemFree, CoUninitialize,
                StructuredStorage::{PropVariantClear, PropVariantToStringAlloc},
                COINIT_MULTITHREADED,
            },
            UI::Shell::PropertiesSystem::{
                IPropertyStore, SHGetPropertyStoreFromParsingName, GPS_FASTPROPERTIESONLY,
            },
        },
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok().ok()? };
    let _guard = Apartment;
    let store: IPropertyStore = unsafe {
        SHGetPropertyStoreFromParsingName(
            &HSTRING::from(path.as_os_str()),
            None,
            GPS_FASTPROPERTIESONLY,
        )
        .ok()?
    };
    let get = |key: &PROPERTYKEY| -> Option<String> {
        unsafe {
            let mut field = store.GetValue(key).ok()?;
            let result = PropVariantToStringAlloc(&field);
            let _ = PropVariantClear(&mut field);
            let raw = result.ok()?;
            if raw.is_null() {
                return None;
            }
            let text = raw.to_string().ok();
            CoTaskMemFree(Some(raw.0.cast()));
            text
        }
    };
    Some((
        get(&PKEY_StorageProviderFileIdentifier)?,
        get(&PKEY_StorageProviderFileRemoteUri)?,
    ))
}
#[cfg(not(windows))]
fn properties(_: &std::path::Path) -> Option<(String, String)> {
    None
}
fn equal(remote_id: &str, link: &str, data: Option<(String, String)>) -> bool {
    !remote_id.is_empty()
        && link.starts_with("https://")
        && data.is_some_and(|(id, uri)| id == remote_id && uri == link)
}
pub(crate) fn find(
    rows: &[Item],
    rules: &Rules,
    name: &str,
    id: &str,
    url: &str,
    size: Option<u64>,
) -> Option<String> {
    let mut matched = None;
    let mut attempts = 0;
    for entry in rows {
        let Some(info) = &entry.cloud else { continue };
        if info.provider != "OneDrive"
            || entry.path.file_name()?.to_str()? != name
            || size != Some(entry.size)
            || !super::receipt::unchanged(entry, rules)
        {
            continue;
        }
        attempts += 1;
        if attempts > 64 {
            return None;
        }
        if equal(id, url, properties(&entry.path)) {
            if matched.is_some() {
                return None;
            }
            matched = Some(info.status.clone())
        }
    }
    matched
}
#[test]
fn not_a_match_without_both_provider_values() {
    let link = "https://example.test/drive/doc";
    let pair = Some(("opaque".into(), link.into()));
    assert!(equal("opaque", link, pair.clone()));
    assert!(!equal("opaque", "https://example.test/other", pair.clone()));
    assert!(!equal("unrelated", link, pair));
    assert!(!equal("opaque", link, None))
}
