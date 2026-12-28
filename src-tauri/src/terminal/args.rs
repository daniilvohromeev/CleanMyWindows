use super::{Fault, Lang, Result};
use crate::cleanup;
use std::collections::BTreeSet;
pub const USAGE:&str="cleanmywindows-cli scan [--profile clean|privacy|files|full|quick] [--kind TYPE] [--days N] [--json]
cleanmywindows-cli scan --folder PATH [--json]
cleanmywindows-cli clean [--profile clean|privacy] [--kind TYPE] [--days N] [--json | --apply]
cleanmywindows-cli project PATH [--json | --apply]
cleanmywindows-cli bin [--json | --apply]
cleanmywindows-cli disk [PATH] [--filter TEXT] [--offset N] [--json | --interactive]
cleanmywindows-cli exclude list [--scope MODULE] [--json]
cleanmywindows-cli exclude add PATH --scope MODULE
cleanmywindows-cli exclude remove ID --scope MODULE [--apply]
cleanmywindows-cli settings [--json]
cleanmywindows-cli --version
--lang ru|en";

#[derive(PartialEq, Debug, Clone, Copy)]
pub enum Action {
    Help,
    Version,
    Scan,
    Clean,
    Project,
    Bin,
    Disk,
    List,
    Add,
    Remove,
    Settings,
}
pub const SCOPES: [&str; 12] = [
    "all",
    "clean",
    "privacy",
    "files",
    "space",
    "resources",
    "mail",
    "browser",
    "lost",
    "apps",
    "updates",
    "cloud",
];
pub struct Options {
    pub action: Action,
    pub target: Option<String>,
    pub lang: Lang,
    pub json: bool,
    pub apply: bool,
    pub interactive: bool,
    pub profile: String,
    pub days: u32,
    pub kinds: BTreeSet<String>,
    pub scope: Option<String>,
    pub offset: usize,
    pub filter: String,
}
impl Options {
    pub fn parse(args: &[String], lang: Lang) -> Result<Self> {
        use Action::*;
        let invalid = || {
            Fault::Usage(lang.t(
                "Проверьте параметры команды. Справка доступна по --help.",
                "Check the arguments. Use --help for usage.",
            ))
        };
        let mut flags = BTreeSet::<&str>::new();
        let mut opts = Self {
            action: Help,
            target: None,
            lang,
            json: false,
            apply: false,
            interactive: false,
            profile: "clean".into(),
            days: 7,
            kinds: BTreeSet::new(),
            scope: None,
            offset: 0,
            filter: String::new(),
        };
        let mut words = vec![];
        let mut it = args.iter().map(|s| s.as_str());
        while let Some(arg) = it.next() {
            if !arg.starts_with('-') {
                if arg.is_empty() {
                    return Err(invalid());
                }
                words.push(arg);
                continue;
            }
            if !flags.insert(arg) && arg != "--kind" {
                return Err(invalid());
            }
            let mut value = || {
                it.next()
                    .filter(|v| !v.is_empty() && !v.starts_with('-'))
                    .ok_or_else(invalid)
            };
            match arg {
                "--help" | "-h" | "--version" => words.push(arg),
                "--lang" => {
                    if !matches!(value()?, "en" | "ru") {
                        return Err(invalid());
                    }
                }
                "--json" => opts.json = true,
                "--apply" => opts.apply = true,
                "--interactive" => opts.interactive = true,
                "--profile" => opts.profile = value()?.to_owned(),
                "--folder" => opts.target = Some(value()?.to_owned()),
                "--kind" => {
                    if !opts.kinds.insert(value()?.to_owned()) {
                        return Err(invalid());
                    }
                }
                "--days" => opts.days = value()?.parse().map_err(|_| invalid())?,
                "--scope" => opts.scope = Some(value()?.to_owned()),
                "--filter" => opts.filter = value()?.to_owned(),
                "--offset" => opts.offset = value()?.parse().map_err(|_| invalid())?,
                _ => return Err(invalid()),
            }
        }
        let act = match words.as_slice() {
            [] | ["help" | "--help" | "-h"] => Help,
            ["--version"] => Version,
            ["scan"] => Scan,
            ["clean"] => Clean,
            ["bin"] => Bin,
            ["settings"] => Settings,
            ["disk"] => Disk,
            ["disk", p] => {
                opts.target = Some(p.to_string());
                Disk
            }
            ["project", p] => {
                opts.target = Some(p.to_string());
                Project
            }
            ["exclude", "list"] => List,
            ["exclude", "add", p] => {
                opts.target = Some(p.to_string());
                Add
            }
            ["exclude", "remove", id] => {
                opts.target = Some(id.to_string());
                Remove
            }
            _ => return Err(invalid()),
        };
        let has = |s| flags.contains(s);
        if (opts.apply && (!matches!(act, Clean | Project | Bin | Remove) || opts.json))
            || (opts.interactive && (act != Disk || opts.json))
            || ((has("--filter") || has("--offset")) && act != Disk)
            || (has("--folder")
                && (act != Scan || has("--days") || has("--kind") || has("--profile")))
            || (matches!(act, Add | Remove) && opts.scope.is_none())
            || (opts
                .scope
                .as_ref()
                .is_some_and(|s| !SCOPES.contains(&s.as_str()))
                || (has("--scope") && !matches!(act, List | Add | Remove)))
            || ((has("--days") || has("--kind") || has("--profile"))
                && !matches!(act, Scan | Clean))
            || !(1..=365).contains(&opts.days)
            || !matches!(
                opts.profile.as_str(),
                "clean" | "privacy" | "quick" | "full" | "files"
            )
            || (act == Clean && !matches!(opts.profile.as_str(), "clean" | "privacy"))
            || (opts.profile == "files" && (has("--days") || has("--kind")))
            || (matches!(act, Add | Remove) && opts.json)
        {
            return Err(invalid());
        }
        let catalog = cleanup::kinds();
        for kind in &opts.kinds {
            if !catalog.contains(kind.as_str())
                || (!matches!(opts.profile.as_str(), "full" | "quick")
                    && crate::protection::module(kind) != opts.profile)
            {
                return Err(Fault::Usage(lang.t(
                    "Тип не входит в профиль. Список доступен в settings.",
                    "Unknown type for this profile. See settings.",
                )));
            }
        }
        if has("--folder") {
            opts.profile = "files".into();
        }
        opts.action = act;
        Ok(opts)
    }
}
