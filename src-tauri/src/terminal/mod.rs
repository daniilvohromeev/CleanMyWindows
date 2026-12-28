// CLI and Tauri share the scanner, capabilities and exclusion files. No
// webview, remote requests, plugin startup or persistent telemetry here.
mod args;
mod review;
#[cfg(test)]
mod tests;
mod tree;

use crate::{
    cleanup, native,
    protection::{Rule, Rules},
};
use args::{Action, Options, SCOPES, USAGE};
use serde::Serialize;
use serde_json::json;
use std::{
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
};

const PARTIAL: u8 = 2;
type Result<T> = std::result::Result<T, Fault>;
#[derive(Debug)]
enum Fault {
    Usage(&'static str),
    Failure(String),
    Cancelled,
    IO(io::Error),
}
impl From<String> for Fault {
    fn from(s: String) -> Self {
        Self::Failure(s)
    }
}
impl From<&str> for Fault {
    fn from(s: &str) -> Self {
        Self::Failure(s.to_owned())
    }
}
impl From<io::Error> for Fault {
    fn from(e: io::Error) -> Self {
        Self::IO(e)
    }
}
#[derive(Clone, Copy, Debug)]
struct Lang(bool);
impl Lang {
    fn t<'a>(self, ru: &'a str, en: &'a str) -> &'a str {
        if self.0 {
            ru
        } else {
            en
        }
    }
    fn resolve(args: &[String]) -> Self {
        if let Some(pair) = args.windows(2).find(|a| a[0] == "--lang") {
            return Self(pair[1] == "ru");
        }
        let language = native::system_locale()
            .or_else(|| std::env::var("LANG").ok())
            .unwrap_or_default();
        Self(language.to_ascii_lowercase().starts_with("ru"))
    }
}
struct Console<'a> {
    input: &'a mut dyn BufRead,
    out: &'a mut dyn Write,
    lang: Lang,
}
impl Console<'_> {
    fn json(&mut self, data: &impl Serialize) -> Result<()> {
        serde_json::to_writer(&mut self.out, data).map_err(|e| Fault::Failure(e.to_string()))?;
        writeln!(self.out)?;
        Ok(())
    }
    fn prompt(&mut self, label: &str) -> Result<String> {
        write!(self.out, "{label} ")?;
        self.out.flush()?;
        let mut line = String::new();
        if (&mut *self.input).take(4097).read_line(&mut line)? == 0 || line.len() > 4096 {
            return Err(Fault::Cancelled);
        }
        Ok(line.trim().into())
    }
    fn confirm(&mut self, action: &str) -> Result<()> {
        let mut random = [0u8; 4];
        getrandom::fill(&mut random).map_err(|_| {
            Fault::Failure(
                self.lang
                    .t(
                        "Не удалось создать подтверждение",
                        "Could not prepare confirmation",
                    )
                    .into(),
            )
        })?;
        let code = format!("{action} {:06}", u32::from_ne_bytes(random) % 1_000_000);
        writeln!(
            self.out,
            "{}  {code}",
            self.lang.t("Для подтверждения введите", "Type to confirm")
        )?;
        if self.prompt(">")? != code {
            return Err(Fault::Cancelled);
        }
        Ok(())
    }
}
fn safe(s: &str) -> String {
    let mut text = String::new();
    for c in s.chars() {
        if c.is_control()
            || matches!(c,'\u{061c}'|'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}')
        {
            text.extend(c.escape_unicode());
        } else {
            text.push(c)
        }
    }
    text
}
fn display(p: &Path) -> String {
    safe(&p.to_string_lossy())
}
fn absolute(raw: &str) -> Result<PathBuf> {
    let p = std::path::absolute(raw)?;
    if !crate::protection::local_path(&p) {
        return Err("Only ordinary local paths are supported".into());
    }
    Ok(p)
}

pub fn run(args: &[String], terminal: bool, input: &mut dyn BufRead, out: &mut dyn Write) -> u8 {
    let lang = Lang::resolve(args);
    let mut io = Console { input, out, lang };
    let status = Options::parse(args, lang).and_then(|opt| {
        if (opt.apply || opt.interactive) && !terminal {
            return Err(Fault::Usage(lang.t(
                "Для интерактивного режима нужны клавиатура и терминал.",
                "An interactive terminal is required for this operation.",
            )));
        }
        execute(&opt, &mut io, &Rules::config()?)
    });
    let (code, message) = match status {
        Ok(code) => return code,
        Err(Fault::Usage(msg)) => (64, msg.to_owned()),
        Err(Fault::Failure(msg)) => (1, local_error(&msg, lang)),
        Err(Fault::Cancelled) => (
            3,
            lang.t("Отменено. Изменений нет.", "Cancelled. Nothing changed.")
                .into(),
        ),
        Err(Fault::IO(e)) => (1, e.to_string()),
    };
    if args.iter().any(|a| a == "--json") {
        let _ = io.json(&json!({"schema":1,"error":message,"exit":code}));
    } else {
        let _ = writeln!(io.out, "{}", safe(&message));
    }
    code
}
fn local_error(msg: &str, lang: Lang) -> String {
    if lang.0 {
        return msg.to_owned();
    }
    match msg {
        "Диск или папка недоступны. Подключите устройство и повторите проверку." => {
            "Drive or folder unavailable. Reconnect and retry."
        }
        "Список исключений изменяется в другом окне" => {
            "The exclusion list is being updated. Retry."
        }
        "Обновите список исключений" => {
            "The exclusion changed. Refresh the list."
        }
        "Не удалось прочитать исключения. Изменения заблокированы." => {
            "Unable to read exclusions. No changes are allowed."
        }
        "Не удалось сохранить исключения" => {
            "Could not save exclusions."
        }
        "Выберите существующий локальный файл или папку" => {
            "Choose an existing local file or folder."
        }
        "Это не папка" => "Not a directory.",
        "Выберите папку проекта" => "Choose a project directory.",
        "PowerShell недоступен" => "PowerShell is unavailable.",
        "Время ожидания ответа Windows истекло" => {
            "Windows did not respond in time."
        }
        "Содержимое корзины изменилось. Повторите проверку." => {
            "Recycle Bin contents changed. Scan again."
        }
        _ => msg,
    }
    .into()
}

fn execute(opt: &Options, io: &mut Console<'_>, config: &Path) -> Result<u8> {
    let l = opt.lang;
    match opt.action {
        Action::Help => {
            let hint=l.t("По умолчанию показывается предварительный список. Удаление доступно только с --apply и ручным подтверждением в терминале.","Cleanup is preview-only by default. Deletion requires --apply and manual confirmation in a terminal.");
            if opt.json {
                io.json(&json!({"schema":1,"usage":USAGE,"note":hint}))?;
            } else {
                writeln!(io.out, "{USAGE}\n\n{hint}")?;
            }
        }
        Action::Version => {
            let version = env!("CARGO_PKG_VERSION");
            if opt.json {
                io.json(&json!({"schema":1,"version":version,"rules":cleanup::version()}))?;
            } else {
                writeln!(io.out, "CleanMyWindows {version}")?;
            }
        }
        Action::Settings => {
            let (browser, clean): (Vec<_>, Vec<_>) = cleanup::kinds()
                .into_iter()
                .partition(|s| cleanup::browser(s));
            if opt.json {
                io.json(&json!({"schema":1,"exclusions":config,"defaultDays":7,"profile":"clean","telemetry":false,"scopes":SCOPES,"kinds":{"clean":clean,"privacy":browser},"rules":cleanup::version()}))?;
            } else {
                writeln!(
                    io.out,
                    "{}  {}",
                    l.t("Исключения", "Exclusions"),
                    display(config)
                )?;
                writeln!(
                    io.out,
                    "{}",
                    l.t(
                        "По умолчанию  clean  7 дней\nТелеметрия отключена",
                        "Defaults  clean  7 days\nTelemetry off"
                    )
                )?;
                writeln!(
                    io.out,
                    "--scope  {}\nclean  {}\nprivacy  {}",
                    SCOPES.join(" "),
                    clean.join(" "),
                    browser.join(" ")
                )?;
            }
        }
        Action::List | Action::Add | Action::Remove => exclusions(opt, io, config)?,
        Action::Disk => return tree::run(opt, io, config),
        _ => return review::run(opt, io, config),
    }
    Ok(0)
}

fn exclusions(opt: &Options, io: &mut Console<'_>, config: &Path) -> Result<()> {
    let mut rules = Rules::read(config)?;
    let scope = opt
        .scope
        .as_deref()
        .map(|s| if s == "all" { "" } else { s });
    let target = opt.target.as_deref().unwrap_or_default();
    if opt.action == Action::Add {
        let item = Rule::path(&absolute(target)?, false)?.scoped(scope.unwrap_or_default())?;
        rules.add(config, item)?;
    }
    let rows: Vec<_> = rules
        .list()
        .iter()
        .filter(|r| {
            scope.is_none_or(|s| s == r.scope) && (opt.action != Action::Remove || r.id == target)
        })
        .collect();
    if opt.action == Action::Remove && rows.len() != 1 {
        return Err(opt
            .lang
            .t(
                "Правило не найдено в указанной области",
                "Rule not found in the selected scope",
            )
            .into());
    }
    if opt.json {
        io.json(&json!({"schema":1,"rules":rows}))?;
    } else {
        for r in &rows {
            let scope = if r.scope.is_empty() {
                "all"
            } else {
                r.scope.as_str()
            };
            writeln!(io.out, "{}  {scope}  {}", safe(&r.id), safe(&r.label))?;
            for p in &r.paths {
                if p.to_string_lossy() != r.label {
                    writeln!(io.out, "    {}", display(p))?;
                }
            }
        }
        if rows.is_empty() {
            writeln!(io.out, "{}", opt.lang.t("Нет правил", "No rules"))?;
        }
        if opt.action == Action::Remove {
            if opt.apply {
                io.confirm("REMOVE")?;
                let expected = rows[0].clone();
                rules.remove_if_equal(config, &expected)?;
                writeln!(io.out, "{}", opt.lang.t("Правило удалено", "Rule removed"))?;
            } else {
                writeln!(
                    io.out,
                    "{}",
                    opt.lang.t(
                        "Предпросмотр. Для снятия защиты укажите --apply.",
                        "Preview. Use --apply to remove this rule."
                    )
                )?;
            }
        }
    }
    Ok(())
}
