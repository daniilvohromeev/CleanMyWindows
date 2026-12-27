use super::{Source, Tree};
use serde::Serialize;
use std::collections::BTreeMap;
#[derive(Serialize, Debug)]
pub struct Breakdown {
    pub time: u64,
    pub groups: BTreeMap<&'static str, u64>,
    pub other: u64,
    pub partial: bool,
}
fn bucket(name: &str, system: bool) -> Option<&'static str> {
    match name.to_ascii_lowercase().as_str() {
        "windows" | "pagefile.sys" | "swapfile.sys" | "hiberfil.sys" if system => Some("system"),
        "program files" | "program files (x86)" | "programdata" | "windowsapps" | "xboxgames" => {
            Some("apps")
        }
        "users" if system => Some("users"),
        "$recycle.bin" => Some("bin"),
        _ => None,
    }
}
impl Tree {
    // Use the top-level nodes of an existing authorized scan. Never rescan
    // a drive or send any personal paths and names to the tray.
    pub fn breakdown(&self, volume: &Source) -> Option<Breakdown> {
        let source = self.source.as_ref()?;
        if source.folder || volume.id != source.id || self.root != volume.drive {
            return None;
        }
        let mut report = Breakdown {
            time: self.token.parse::<u64>().ok()? / 1_000_000,
            groups: BTreeMap::new(),
            other: volume.total.checked_sub(volume.free)?,
            partial: self.nodes[0].skipped > 0,
        };
        for id in self.nodes[0].children.as_ref()?.iter() {
            let node = &self.nodes[*id];
            if node.deleted || node.bytes == 0 {
                continue;
            }
            let Some(kind) = bucket(&node.name, source.system) else {
                continue;
            };
            if self.rules.intersects(&self.root.join(&*node.name)) {
                report.partial = true;
                continue;
            }
            // Logical sizes may exceed occupied bytes on compressed or
            // hard-linked volumes. Leave those categories unclassified.
            if node.bytes > report.other {
                report.partial = true;
                continue;
            }
            *report.groups.entry(kind).or_default() += node.bytes;
            report.other -= node.bytes;
        }
        Some(report)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn total_includes_uncategorized_space_and_never_uses_another_drive() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        for dir in ["Users", "Program Files", "Custom"] {
            std::fs::create_dir(root.join(dir)).unwrap();
            std::fs::write(root.join(dir).join("test"), [9u8; 32]).unwrap();
        }
        let mut tree =
            Tree::scan(&root, &std::sync::atomic::AtomicBool::new(false), |_, _| {}).unwrap();
        let mut device = Source {
            id: "d".into(),
            root: root.clone(),
            drive: root,
            system: true,
            name: String::new(),
            folder: false,
            readonly: false,
            removable: false,
            total: 200,
            free: 60,
            fingerprint: "fixture".into(),
        };
        tree.source = Some(device.clone());
        let b = tree.breakdown(&device).unwrap();
        assert_eq!(b.groups["users"], 32);
        assert_eq!(b.other + b.groups.values().sum::<u64>(), 140);
        device.free = 189;
        let b = tree.breakdown(&device).unwrap();
        assert!(b.partial && b.groups.is_empty() && b.other == 11);
        device.id = "other".into();
        assert!(tree.breakdown(&device).is_none());
    }
}
