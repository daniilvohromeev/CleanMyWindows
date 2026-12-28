use std::{
    io::{self, IsTerminal},
    process::ExitCode,
};
fn main() -> ExitCode {
    let tty = io::stdin().is_terminal() && io::stdout().is_terminal();
    let args: Result<Vec<_>, _> = std::env::args_os()
        .skip(1)
        .map(|s| s.into_string())
        .collect();
    let Ok(args) = args else {
        eprintln!("Invalid Unicode argument");
        return ExitCode::from(64);
    };
    let code = cleanmywindows::terminal::run(
        &args,
        tty,
        &mut io::stdin().lock(),
        &mut io::stdout().lock(),
    );
    ExitCode::from(code)
}
