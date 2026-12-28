use super::{
    absolute, display, safe, Action, Console, Fault, Lang, Options, Result, Rules, PARTIAL,
};
use crate::{
    cleanup,
    library::{self, Inventory},
    recycle, upkeep, volumes, Outcome, Report, Root,
};
use serde::Serialize;
use std::{
    borrow::Cow,
    collections::{BTreeSet, HashSet},
    path::Path,
    sync::atomic::AtomicBool,
};

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Plan {
    Scan {
        #[serde(skip)]
        roots: Vec<Root>,
        report: Box<Report>,
        estimate: upkeep::Estimate,
    },
    Project {
        manifests: Vec<&'static str>,
        inventory: Box<Inventory>,
    },
    Bin {
        review: recycle::Review,
    },
}
#[derive(Serialize)]
struct Preview<'a> {
    schema: u8,
    rules: &'static str,
    partial: bool,
    entries: usize,
    bytes: u64,
    plan: &'a Plan,
}
struct Row<'a> {
    id: &'a str,
    path: Cow<'a, Path>,
    owner: &'a str,
    bytes: u64,
    locked: bool,
    original: Option<&'a Path>,
}
impl Row<'_> {
    fn print(&self, index: usize, io: &mut Console<'_>) -> Result<()> {
        writeln!(
            io.out,
            "{:>5}  {:>14} B  {}  {}{}",
            index + 1,
            self.bytes,
            safe(self.owner),
            display(&self.path),
            if self.locked {
                io.lang.t("  защищено", "  protected")
            } else {
                ""
            }
        )?;
        if let Some(p) = self.original {
            writeln!(io.out, "       {}", display(p))?;
        }
        Ok(())
    }
}

fn scan(opt: &Options, rules: &Rules) -> Result<Plan> {
    let stop = AtomicBool::new(false);
    match opt.action {
        Action::Project => {
            let p = absolute(opt.target.as_deref().unwrap_or_default())?;
            let source = volumes::Source::capture(&p)?;
            let inventory = Inventory::project(source, &rules.for_scope("resources"), &stop)?;
            Ok(Plan::Project {
                manifests: library::project_manifests(&p),
                inventory: Box::new(inventory),
            })
        }
        Action::Bin => {
            if !cfg!(windows) {
                return Err(opt
                    .lang
                    .t("Требуется Windows", "Windows is required")
                    .into());
            }
            let mut review = recycle::shell_items(&[])?;
            review.bind(&volumes::list(), &rules.for_scope("resources"));
            Ok(Plan::Bin { review })
        }
        Action::Clean | Action::Scan => {
            let chosen = opt
                .target
                .as_deref()
                .map(|p| -> Result<_> { Ok(volumes::Source::capture(&absolute(p)?)?) })
                .transpose()?;
            let scope = match opt.profile.as_str() {
                "quick" | "full" => "smart",
                other => other,
            };
            let mut blocked = HashSet::new();
            if !opt.kinds.is_empty() {
                for name in cleanup::kinds() {
                    if !opt.kinds.contains(name) {
                        blocked.insert(name.to_owned());
                    }
                }
                blocked.extend(["files".into(), "bins".into(), "mail".into()]);
            }
            let (roots, report) = cleanup::Request {
                scope,
                quick: opt.profile == "quick",
                days: opt.days,
                blocked,
                chosen,
                limit: crate::BATCH,
            }
            .run(&stop, rules, |_, _| {})?;
            let ids = report
                .files
                .iter()
                .filter(|f| !crate::personal(&f.kind) && !f.locked)
                .map(|f| f.id.clone())
                .collect();
            let estimate = upkeep::estimate(&report.files, &ids, rules);
            Ok(Plan::Scan {
                roots,
                report: Box::new(report),
                estimate,
            })
        }
        _ => Err(Fault::Usage("Use --help")),
    }
}

impl Plan {
    fn partial(&self) -> bool {
        match self {
            Plan::Scan {
                report: r,
                estimate,
                ..
            } => {
                r.skipped > 0
                    || r.limited
                    || r.partial_mail
                    || estimate.skipped > 0
                    || r.coverage.iter().any(|c| {
                        matches!(
                            c.status,
                            "partial" | "denied" | "limit" | "unavailable" | "unrecognized"
                        )
                    })
            }
            Plan::Project { inventory: i, .. } => {
                i.skipped > 0 || i.limited || !i.unavailable.is_empty()
            }
            Plan::Bin { review: r } => r.skipped > 0,
        }
    }
    fn rows(&self) -> Vec<Row<'_>> {
        match self {
            Plan::Scan { report, .. } => report
                .files
                .iter()
                .map(|f| Row {
                    id: &f.id,
                    path: Cow::Borrowed(&f.path),
                    owner: &f.kind,
                    bytes: f.size,
                    locked: f.locked,
                    original: None,
                })
                .collect(),
            Plan::Project { inventory, .. } => inventory
                .rows
                .iter()
                .map(|f| Row {
                    id: &f.id,
                    path: Cow::Borrowed(&f.path),
                    owner: &f.owner,
                    bytes: f.bytes,
                    locked: f.locked,
                    original: None,
                })
                .collect(),
            Plan::Bin { review } => review
                .rows
                .iter()
                .map(|f| Row {
                    id: &f.id,
                    path: Cow::Owned(f.original()),
                    owner: if f.folder { "folder" } else { "file" },
                    bytes: f.bytes,
                    locked: !f.verified(),
                    original: Some(&f.location),
                })
                .collect(),
        }
    }
    fn remove(&mut self, ids: &HashSet<String>, rules: &Rules) -> Result<Outcome> {
        if ids.is_empty()
            || self
                .rows()
                .iter()
                .filter(|r| !r.locked && ids.contains(r.id))
                .count()
                != ids.len()
        {
            return Err(Fault::Cancelled);
        }
        let mut outcome = match self {
            Plan::Scan { roots, report, .. } => {
                if report.files.iter().any(|i| crate::personal(&i.kind)) || report.source.is_some()
                {
                    return Err(Fault::Cancelled);
                }
                crate::change_at(
                    &crate::native::vault()?,
                    roots,
                    &mut report.files,
                    ids,
                    "delete",
                    rules,
                    None,
                )
            }
            Plan::Project { inventory, .. } => {
                inventory.remove(ids, &rules.for_scope("resources"))?
            }
            Plan::Bin { review } => {
                let items = review.request(ids, &rules.for_scope("resources"))?;
                let response = recycle::shell_items(&items)?;
                review.confirm(&items, response.success)
            }
        };
        outcome.failed = ids.len().saturating_sub(outcome.success.len());
        Ok(outcome)
    }
}

fn picked(text: &str, rows: &[Row<'_>], lang: Lang) -> Result<BTreeSet<usize>> {
    if text.is_empty() {
        return Err(Fault::Cancelled);
    }
    let invalid = || {
        Fault::Usage(lang.t(
            "Укажите номера незаблокированных строк через запятую.",
            "Enter a comma-separated list of unlocked row numbers.",
        ))
    };
    let mut result = BTreeSet::new();
    if text == "all" {
        result.extend(
            rows.iter()
                .enumerate()
                .filter(|(_, r)| !r.locked)
                .map(|(i, _)| i),
        );
    } else {
        for token in text.split(',') {
            let i = token
                .trim()
                .parse::<usize>()
                .ok()
                .and_then(|n| n.checked_sub(1))
                .ok_or_else(invalid)?;
            if rows.get(i).is_none_or(|r| r.locked) || !result.insert(i) {
                return Err(invalid());
            }
        }
    }
    if result.is_empty() {
        return Err(Fault::Cancelled);
    }
    Ok(result)
}
pub(super) fn run(opts: &Options, io: &mut Console<'_>, config: &Path) -> Result<u8> {
    let rules = Rules::read(config)?;
    let mut review = scan(opts, &rules)?;
    let rows = review.rows();
    let partial = review.partial();
    let code = if partial { PARTIAL } else { 0 };
    let label = io.lang;
    let bytes = rows
        .iter()
        .fold(0u64, |size, r| size.saturating_add(r.bytes));
    if opts.json {
        io.json(&Preview {
            schema: 1,
            rules: cleanup::version(),
            partial,
            entries: rows.len(),
            bytes,
            plan: &review,
        })?;
        return Ok(code);
    }
    if let Plan::Project { manifests, .. } = &review {
        writeln!(
            io.out,
            "{}  {}",
            label.t("Файлы проекта", "Project manifests"),
            if manifests.is_empty() {
                "—".to_owned()
            } else {
                manifests.join("  ")
            }
        )?;
    }
    for (i, r) in rows.iter().enumerate() {
        r.print(i, io)?;
    }
    writeln!(
        io.out,
        "{}  {}  {} B",
        label.t("Записей", "Entries"),
        rows.len(),
        bytes
    )?;
    if let Plan::Scan {
        estimate, report, ..
    } = &review
    {
        let total = estimate
            .groups
            .values()
            .flat_map(|group| group.values())
            .fold(0u64, |a, n| a.saturating_add(*n));
        let excluded: usize = report.coverage.iter().map(|r| r.excluded).sum();
        writeln!(
            io.out,
            "{}  {}  {}  {}",
            label.t("Проверено", "Checked"),
            report.checked,
            label.t("Исключено", "Excluded"),
            excluded
        )?;
        if report.files.iter().any(|f| !crate::personal(&f.kind)) {
            writeln!(
                io.out,
                "{}  {total} B",
                label.t("Оценка освобождения места", "Estimated recovery")
            )?;
        }
    }
    if partial {
        writeln!(
            io.out,
            "{}",
            label.t(
                "Проверка неполная. Причины доступны с --json.",
                "Partial scan. Use --json to inspect coverage."
            )
        )?;
    }
    if !opts.apply || !rows.iter().any(|r| !r.locked) {
        writeln!(io.out, "{}", label.t("Изменений нет.", "Nothing changed."))?;
        return Ok(code);
    }
    let choice = io.prompt(label.t(
        "Номера через запятую, all для всех доступных или Enter для отмены",
        "Row numbers separated by commas, all for every unlocked row, or Enter to cancel",
    ))?;
    let selection = picked(&choice, &rows, label)?;
    writeln!(
        io.out,
        "{}",
        label.t("Будут удалены навсегда", "Selected for permanent deletion")
    )?;
    let mut selected = HashSet::new();
    let mut total = 0u64;
    let mut paths = Vec::new();
    for index in &selection {
        let r = &rows[*index];
        r.print(*index, io)?;
        selected.insert(r.id.to_owned());
        paths.push(r.original.unwrap_or(&r.path));
        total = total.saturating_add(r.bytes);
    }
    writeln!(
        io.out,
        "{}  {}  {} B",
        label.t("Выбрано", "Selected"),
        selected.len(),
        total
    )?;
    io.confirm("DELETE")?;
    let _lease = Rules::edit_guard(config)?;
    let fresh = Rules::read(config)?;
    if fresh.list() != rules.list() {
        return Err(label
            .t(
                "Исключения изменились. Повторите проверку.",
                "Exclusions changed. Scan again.",
            )
            .into());
    }
    let volumes = upkeep::Snapshot::capture(paths.into_iter());
    let by_id: Vec<_> = selection
        .into_iter()
        .map(|i| (i, rows[i].id.to_string()))
        .collect();
    let result = review.remove(&selected, &fresh)?;
    drop(_lease);
    writeln!(
        io.out,
        "{}  {}  {}  {}",
        label.t("Удалено", "Removed"),
        result.success.len(),
        label.t("Пропущено", "Skipped"),
        result.failed
    )?;
    for (i, id) in by_id {
        if let Some(reason) = result.errors.get(&id) {
            writeln!(io.out, "{}  {}", i + 1, reason)?;
        }
    }
    for change in volumes.finish() {
        writeln!(
            io.out,
            "{}  {}  {} B  →  {} B",
            safe(&change.drive),
            label.t("Свободно", "Free"),
            change.before,
            change.after
        )?;
    }
    Ok(if result.failed > 0 { PARTIAL } else { code })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        time::{Duration, SystemTime},
    };
    #[test]
    fn only_approved_unchanged_temporary_files_can_be_removed() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let folder = base.join("cache");
        fs::create_dir(&folder).unwrap();
        for n in [
            "pick.tmp",
            "stale.tmp",
            "unmarked.tmp",
            "keep.tmp",
            "user.txt",
        ] {
            let f = folder.join(n);
            fs::write(&f, b"disposable test content").unwrap();
            fs::File::options()
                .write(true)
                .open(f)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(8 * 86400))
                .unwrap();
        }
        let mut rules = Rules::default();
        rules
            .add(
                &base.join("rules.json"),
                crate::protection::Rule::path(&folder.join("keep.tmp"), false).unwrap(),
            )
            .unwrap();
        let roots = vec![Root("temp".to_owned(), folder.clone())];
        let report =
            crate::scan_with(&roots, 7, &AtomicBool::new(false), &rules, |_, _| {}).unwrap();
        let ids = report.files.iter().map(|f| f.id.clone()).collect();
        let estimate = upkeep::estimate(&report.files, &ids, &rules);
        let mut plan = Plan::Scan {
            roots,
            report: Box::new(report),
            estimate,
        };
        let rows = plan.rows();
        assert_eq!(rows.len(), 3);
        assert!(picked("0", &rows, Lang(false)).is_err());
        assert!(picked("1,1", &rows, Lang(false)).is_err());
        assert!(matches!(
            picked("", &rows, Lang(false)),
            Err(Fault::Cancelled)
        ));
        assert_eq!(picked("1,3", &rows, Lang(false)).unwrap().len(), 2);
        let ids = rows
            .iter()
            .filter(|r| !r.path.ends_with("unmarked.tmp"))
            .map(|r| r.id.to_owned())
            .collect();
        fs::write(folder.join("stale.tmp"), b"new data").unwrap();
        let result = plan.remove(&ids, &rules).unwrap();
        assert_eq!((result.success.len(), result.failed), (1, 1));
        assert!(!folder.join("pick.tmp").exists());
        for n in ["stale.tmp", "unmarked.tmp", "keep.tmp", "user.txt"] {
            assert!(folder.join(n).exists());
        }
    }
}
