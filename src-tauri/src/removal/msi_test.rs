//! Opt-in Windows Installer exercise for a disposable profile only. The MSI
//! contains one HKCU flag, no payload files, user interface or custom actions.
use super::{inventory, prepare};
use std::{
    fs,
    os::windows::ffi::OsStrExt,
    path::Path,
    ptr::{null, null_mut},
};
use windows_sys::Win32::System::ApplicationInstallationAndServicing::*;
use winreg::HKCU;
const PRODUCT: &str = "{A6394D4C-325A-4096-B635-3FB54F8BD717}";
const NAME: &str = "CmwDisposableMsi8426";
const KEY: &str = r"Software\CmwDisposableMsi8426";
fn wide(p: impl AsRef<std::ffi::OsStr>) -> Vec<u16> {
    p.as_ref().encode_wide().chain([0]).collect()
}
struct Handle(MSIHANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            MsiCloseHandle(self.0);
        }
    }
}
fn build_msi(dir: &Path, path: &Path) {
    let mut db = Handle(0);
    // Each IDT is local and generated here. No scripts or external installers.
    let tables=[
        ("Property",format!("Property|Value\ns72|l0\nProperty|Property\nProductCode|{PRODUCT}\nProductName|{NAME}\nProductVersion|1.0.0\nManufacturer|CmwTestVendor\nProductLanguage|1033\nINSTALLLEVEL|1")),
        ("Directory","Directory|Directory_Parent|DefaultDir\ns72|S72|l255\nDirectory|Directory\nTARGETDIR||SourceDir\nLocalAppDataFolder|TARGETDIR|.".into()),
        ("Feature","Feature|Feature_Parent|Title|Description|Display|Level|Directory_|Attributes\ns38|S38|L64|L255|I2|i2|S72|i2\nFeature|Feature\nFixture||Fixture||1|1||0".into()),
        ("Component","Component|ComponentId|Directory_|Attributes|Condition|KeyPath\ns72|S38|s72|i2|S255|S72\nComponent|Component\nFlag|{2F84D45E-50E7-4897-87C1-A9FD496EC29D}|LocalAppDataFolder|4||RegFlag".into()),
        ("FeatureComponents","Feature_|Component_\ns38|s72\nFeatureComponents|Feature_|Component_\nFixture|Flag".into()),
        ("Registry",format!("Registry|Root|Key|Name|Value|Component_\ns72|i2|l255|L255|L0|s72\nRegistry|Registry\nRegFlag|1|{KEY}|Installed|yes|Flag")),
        ("InstallExecuteSequence","Action|Condition|Sequence\ns72|S255|I2\nInstallExecuteSequence|Action\nCostInitialize||800\nFileCost||900\nCostFinalize||1000\nInstallValidate||1400\nInstallInitialize||1500\nProcessComponents||1600\nUnpublishFeatures||1800\nRemoveRegistryValues||2600\nWriteRegistryValues||5000\nRegisterUser||6000\nRegisterProduct||6100\nPublishFeatures||6300\nPublishProduct||6400\nInstallFinalize||6600".into()),
    ];
    unsafe {
        assert_eq!(
            MsiOpenDatabaseW(wide(path).as_ptr(), MSIDBOPEN_CREATE, &mut db.0),
            0
        );
        for (name, data) in tables {
            let file = format!("{name}.idt");
            fs::write(
                dir.join(&file),
                data.replace('|', "\t").replace('\n', "\r\n") + "\r\n",
            )
            .unwrap();
            assert_eq!(
                MsiDatabaseImportW(db.0, wide(dir).as_ptr(), wide(&file).as_ptr()),
                0,
                "{name}"
            );
        }
        let mut info = Handle(0);
        assert_eq!(MsiGetSummaryInformationW(db.0, null(), 8, &mut info.0), 0);
        for (id, text) in [
            (PID_TEMPLATE, "Intel;1033"),
            (PID_TITLE, "Installation Database"),
            (PID_REVNUMBER, "{640E1513-EB1A-49AE-A50C-80030E8F791B}"),
        ] {
            assert_eq!(
                MsiSummaryInfoSetPropertyW(info.0, id, 30, 0, null_mut(), wide(text).as_ptr()),
                0
            );
        }
        for (id, n) in [(PID_PAGECOUNT, 200), (PID_WORDCOUNT, 0)] {
            assert_eq!(
                MsiSummaryInfoSetPropertyW(info.0, id, 3, n, null_mut(), null()),
                0
            );
        }
        assert_eq!(MsiSummaryInfoPersist(info.0), 0);
        drop(info);
        assert_eq!(MsiDatabaseCommit(db.0), 0);
    }
}
#[test]
#[ignore = "CMW_TEST_MSI=1 in a disposable Windows user profile only"]
fn msi_registration_and_silent_removal() {
    if std::env::var("CMW_TEST_MSI").as_deref() != Ok("1") {
        return;
    }
    let state = || unsafe { MsiQueryProductStateW(wide(PRODUCT).as_ptr()) };
    assert_eq!(state(), INSTALLSTATE_UNKNOWN);
    assert!(HKCU.open_subkey(KEY).is_err());
    let dir = tempfile::tempdir().unwrap();
    let msi = dir.path().join("test.msi");
    build_msi(dir.path(), &msi);
    struct Guard;
    impl Drop for Guard {
        fn drop(&mut self) {
            // Cleanup is scoped to the exact synthetic product on a failed assertion.
            if unsafe { MsiQueryProductStateW(wide(PRODUCT).as_ptr()) } != INSTALLSTATE_UNKNOWN {
                let _ = crate::native::win("System32/msiexec.exe")
                    .args(["/x", PRODUCT, "/qn", "/norestart"])
                    .status();
            }
        }
    }
    let _guard = Guard;
    let ui = unsafe { MsiSetInternalUI(INSTALLUILEVEL_NONE, null_mut()) };
    let status =
        unsafe { MsiInstallProductW(wide(&msi).as_ptr(), wide("REBOOT=ReallySuppress").as_ptr()) };
    unsafe {
        MsiSetInternalUI(ui, null_mut());
    }
    assert_eq!(status, 0);
    assert_eq!(state(), INSTALLSTATE_DEFAULT);
    let setting = HKCU.open_subkey(KEY).unwrap();
    assert_eq!(setting.get_value::<String, _>("Installed").unwrap(), "yes");
    drop(setting);
    let app = inventory()
        .unwrap()
        .into_iter()
        .find(|p| p.name == NAME && p.msi.as_deref() == Some(PRODUCT))
        .expect("MSI registration");
    let wrong = super::Product {
        name: "Unrelated fixture".into(),
        ..app.clone()
    };
    assert!(super::quiet::resolve(&wrong).is_none());
    let mut plan = prepare(&app.id).unwrap();
    let review = plan.preview();
    assert_eq!(review.method, Some("MSI"));
    let result = plan
        .execute(review.groups.iter().map(|g| g.id.clone()).collect(), false)
        .unwrap();
    assert!(!result.pending && !result.restart);
    assert_eq!(state(), INSTALLSTATE_UNKNOWN);
    assert!(HKCU.open_subkey(KEY).is_err());
}
