//! Only explicit service locations and file types can become candidates.
//! Installation, age, access and profile activity checks are applied by Scan.
use super::{key, Path, Scope};
pub(super) fn shared_dir(n: &str) -> bool {
    matches!(
        n,
        "logs"
            | "log"
            | "cache"
            | "codecache"
            | "shadercache"
            | "shadercaches"
            | "gpucache"
            | "temp"
            | "saved"
            | "update"
            | "updates"
            | "crashpad"
            | "crashdumps"
            | "crashes"
            | "dxcache"
            | "deriveddatacache"
    )
}
pub(super) fn private_dir(name: &str) -> bool {
    matches!(
        key(name).as_str(),
        "saves"
            | "save"
            | "savegames"
            | "savegame"
            | "savedgames"
            | "wgs"
            | "connectedstorage"
            | "systemappdata"
            | "userdata"
            | "usergeneratedcontent"
            | "profiles"
            | "profile"
            | "screenshots"
            | "documents"
            | "backups"
            | "settings"
            | "config"
            | "localstate"
            | "roamingstate"
            | "mods"
    )
}

pub(super) fn candidate(relative: &Path, scope: Scope, weak: bool) -> bool {
    let Some(file) = relative.file_name().and_then(|v| v.to_str()) else {
        return false;
    };
    let ext = relative
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mut parts = relative
        .parent()
        .unwrap_or(Path::new(""))
        .iter()
        .filter_map(|s| s.to_str());
    if scope == Scope::Package {
        let Some(first) = parts.next() else {
            return false;
        };
        if !matches!(
            first.to_ascii_lowercase().as_str(),
            "localcache" | "tempstate"
        ) {
            return false;
        }
        if matches!(
            ext.as_str(),
            "tmp" | "cache" | "log" | "etl" | "dmp" | "mdmp"
        ) {
            return true;
        }
    }
    let kind = parts.rev().find_map(|part| {
        let k = key(part);
        matches!(
            k.as_str(),
            "logs"
                | "log"
                | "crashdumps"
                | "crashpad"
                | "crashes"
                | "cache"
                | "codecache"
                | "gpucache"
                | "shadercache"
                | "shadercaches"
                | "d3dscache"
                | "dxcache"
                | "cachestorage"
                | "dawncache"
                | "update"
                | "updates"
                | "temp"
                | "tempstate"
                | "unity"
                | "deriveddatacache"
        )
        .then_some(k)
    });
    let kind = kind.as_deref().unwrap_or("");
    match kind {
        "log" | "logs" => matches!(ext.as_str(), "log" | "etl") || (!weak && ext == "old"),
        "crashdumps" | "crashpad" | "crashes" => matches!(ext.as_str(), "dmp" | "mdmp"),
        "temp" | "tempstate" | "update" | "updates" => {
            matches!(ext.as_str(), "tmp" | "log" | "etl")
        }
        "shadercache" | "shadercaches" | "dxcache" | "d3dscache" | "deriveddatacache" => matches!(
            ext.as_str(),
            "bin" | "cache" | "tmp" | "upipelinecache" | "ushaderprecache" | "ddc"
        ),
        "cache" | "codecache" | "gpucache" | "cachestorage" | "dawncache" => {
            matches!(ext.as_str(), "tmp" | "cache" | "log")
                || (!weak && matches!(ext.as_str(), "" | "bin" | "dat" | "old" | "index"))
        }
        _ => matches!(
            file.to_ascii_lowercase().as_str(),
            "player.log" | "player-prev.log"
        ),
    }
}
