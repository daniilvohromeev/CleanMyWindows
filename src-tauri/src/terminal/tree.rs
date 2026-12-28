use super::{absolute, safe, Console, Options, Result, Rules, PARTIAL};
use crate::{
    disk::{self, Tree},
    volumes::Source,
};
use std::path::Path;
use std::sync::atomic::AtomicBool;

pub(super) fn run(opts: &Options, io: &mut Console<'_>, config: &Path) -> Result<u8> {
    let root = match opts.target.as_deref() {
        Some(raw) => absolute(raw)?,
        None => disk::system_root()?,
    };
    let source = Source::capture(&root)?;
    let rules = Rules::read(config)?.for_scope("space");
    let mut index = Tree::scan(&root, &AtomicBool::new(false), |_, _| {})?;
    index.bind(source)?;
    index.rules(rules);
    browse(&index, opts, io)
}

// Every navigation request reads at most one page from this immutable tree.
// Neither names nor the prompt can become filesystem operations.
pub(super) fn browse(index: &Tree, opts: &Options, io: &mut Console<'_>) -> Result<u8> {
    let home = index.home();
    let partial = home.current.skipped != 0;
    let token = home.token;
    let (mut current, mut offset, mut filter) = (0, opts.offset, opts.filter.clone());
    let l = io.lang;
    loop {
        index.attached()?;
        let page = index.page(&token, current, &filter, offset)?;
        if opts.json {
            io.json(&serde_json::json!({"schema":1,"partial":partial,"page":page,"offset":offset,
                "next":(offset.saturating_add(page.rows.len())<page.matches).then(||offset+page.rows.len())}))?;
            break;
        }
        writeln!(
            io.out,
            "\n{}  {} B  {} {}  {} {}",
            safe(&page.path),
            page.current.bytes,
            l.t("файлов", "files"),
            page.current.files,
            l.t("пропущено", "skipped"),
            page.current.skipped
        )?;
        writeln!(
            io.out,
            "{}  {}  {} B",
            l.t("Совпадения", "Matches"),
            page.matches,
            page.matched_bytes
        )?;
        for (i, row) in page.rows.iter().enumerate() {
            writeln!(
                io.out,
                "{:>3}  {:>14} B  {}{}{}",
                i + 1,
                row.bytes,
                safe(&row.name),
                if row.folder { "/" } else { "" },
                if row.blocked.is_some() {
                    l.t("  защищено", "  protected")
                } else {
                    ""
                }
            )?;
        }
        if !opts.interactive {
            break;
        }
        let cmd = io.prompt("cd N  up  home  next  prev  find TEXT  clear  quit\n>")?;
        match cmd.as_str() {
            "quit" | "q" => break,
            "next" if offset.saturating_add(page.rows.len()) < page.matches => {
                offset += page.rows.len();
                continue;
            }
            "prev" if offset != 0 => {
                offset = offset.saturating_sub(100);
                continue;
            }
            "home" => {
                current = 0;
                filter.clear();
            }
            "up" => {
                current = page
                    .trail
                    .iter()
                    .rev()
                    .find(|r| r.id != current)
                    .map_or(0, |r| r.id);
                filter.clear();
            }
            "clear" => filter.clear(),
            _ if cmd.starts_with("find ") => filter = cmd[5..].trim().to_owned(),
            _ => {
                let child = cmd
                    .strip_prefix("cd ")
                    .unwrap_or(&cmd)
                    .trim()
                    .parse::<usize>()
                    .ok()
                    .and_then(|n| n.checked_sub(1))
                    .and_then(|i| page.rows.get(i))
                    .filter(|r| r.folder);
                if let Some(record) = child {
                    current = record.id;
                    filter.clear();
                } else {
                    writeln!(
                        io.out,
                        "{}",
                        l.t(
                            "Выберите номер папки или команду.",
                            "Choose a folder number or command."
                        )
                    )?;
                    continue;
                }
            }
        }
        offset = 0;
    }
    Ok(if partial { PARTIAL } else { 0 })
}
