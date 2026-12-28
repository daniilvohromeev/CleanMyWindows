use super::*;
use std::fs;
use std::sync::atomic::AtomicBool;

fn args(raw: &[&str]) -> Vec<String> {
    raw.iter().map(|s| s.to_string()).collect()
}
fn command(raw: &[&str], config: &Path, input: &[u8]) -> Result<(u8, String)> {
    let l = Lang(false);
    let opt = Options::parse(&args(raw), l)?;
    let mut buffer = vec![];
    let mut stdin = input;
    let code = execute(
        &opt,
        &mut Console {
            input: &mut stdin,
            out: &mut buffer,
            lang: l,
        },
        config,
    )?;
    Ok((code, String::from_utf8(buffer).unwrap()))
}
fn data(raw: &[&str], config: &Path) -> serde_json::Value {
    let (_, response) = command(raw, config, b"").unwrap();
    serde_json::from_str(&response).unwrap()
}

#[test]
fn no_unattended_changes_or_mutating_machine_output() {
    for raw in [
        "clean --force",
        "clean --apply",
        "scan --apply",
        "clean --days 0",
        "scan --profile quick --days 400",
        "clean --apply --json",
        "clean --folder target --apply",
        "clean --profile files",
        "clean --profile quick",
        "clean --kind downloads",
        "clean --kind chrome",
        "clean --kind temp --kind temp",
        "disk --interactive",
        "disk --apply",
        "bin --apply --json",
        "exclude remove ID --scope files --apply",
        "project path --apply",
        "exclude add data",
        "exclude add file --scope all --json",
        "exclude remove 33 --scope random",
        "settings --apply",
        "scan --days 1 --days 2",
        "settings --lang xx",
    ] {
        let mut output = vec![];
        let values: Vec<_> = raw.split(' ').map(str::to_string).collect();
        let code = run(&values, false, &mut &b"DELETE 000000\n"[..], &mut output);
        assert_eq!(code, 64, "{raw}");
        if raw.contains("--json") {
            let parsed: serde_json::Value = serde_json::from_slice(&output).unwrap();
            assert_eq!(parsed["exit"], 64);
        }
    }
    assert!(Options::parse(
        &args(&["clean", "--profile", "privacy", "--kind", "chrome"]),
        Lang(true)
    )
    .is_ok());
    assert!(Options::parse(
        &args(&[
            "scan",
            "--profile",
            "full",
            "--kind",
            "temp",
            "--kind",
            "edge"
        ]),
        Lang(true)
    )
    .is_ok());
}
#[test]
fn output_escapes_control_characters_and_cancel_is_non_destructive() {
    assert_eq!(safe("a\n\u{1b}b\u{202e}c"), "a\\u{a}\\u{1b}b\\u{202e}c");
    let mut inbox = &b"no\n"[..];
    let mut out = vec![];
    assert!(matches!(
        (Console {
            lang: Lang(false),
            out: &mut out,
            input: &mut inbox
        })
        .confirm("DELETE"),
        Err(Fault::Cancelled)
    ));
}

#[test]
fn same_folder_scan_scope_and_persisted_exclusions_as_desktop() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().canonicalize().unwrap();
    let root = dir.join("files");
    fs::create_dir(&root).unwrap();
    let path = dir.join("config/exclusions.json");
    for name in ["keep.zip", "extra.zip", "other.zip"] {
        fs::write(root.join(name), b"same copy").unwrap();
    }
    let mut desktop = Rules::default();
    desktop
        .add(
            &path,
            Rule::path(&root.join("keep.zip"), false)
                .unwrap()
                .scoped("files")
                .unwrap(),
        )
        .unwrap();
    let desktop_report = cleanup::Request {
        scope: "files",
        quick: false,
        days: 7,
        blocked: Default::default(),
        chosen: Some(crate::volumes::Source::capture(&root).unwrap()),
        limit: crate::BATCH,
    }
    .run(&AtomicBool::new(false), &desktop, |_, _| {})
    .unwrap()
    .1;
    let cli = data(
        &["scan", "--folder", root.to_str().unwrap(), "--json"],
        &path,
    );
    let report = &cli["plan"]["report"];
    assert_eq!(
        report["coverage"],
        serde_json::to_value(&desktop_report.coverage).unwrap()
    );
    assert_eq!(cli["entries"], desktop_report.files.len());
    assert!(!report["files"].to_string().contains("keep.zip"));
    assert_eq!(
        cli["bytes"],
        desktop_report.files.iter().map(|i| i.size).sum::<u64>()
    );
    assert_eq!(desktop_report.files.len(), 2, "{}", report["coverage"]);
    assert!(root.join("keep.zip").exists());
}

#[test]
fn scoped_exclusions_preserve_concurrent_edits_and_refresh_before_removal() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().canonicalize().unwrap();
    let path = dir.join("config/exclusions.json");
    let file = dir.join("notes.txt");
    fs::write(&file, b"local").unwrap();
    let mut desktop = Rules::default();
    let old = Rule::path(&file, false).unwrap();
    desktop.add(&path, old.clone()).unwrap();
    let add = [
        "exclude",
        "add",
        dir.to_str().unwrap(),
        "--scope",
        "resources",
    ];
    let lease = Rules::edit_guard(&path).unwrap();
    assert!(command(&add, &path, b"").is_err());
    drop(lease);
    command(&add, &path, b"").unwrap();
    assert_eq!(desktop.current(&path).unwrap().list().len(), 2);
    assert_eq!(
        data(
            &["exclude", "list", "--scope", "resources", "--json"],
            &path
        )["rules"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let mut changed = old.clone();
    changed.scope = "privacy".into();
    assert!(desktop.remove_if_equal(&path, &changed).is_err());
    assert!(matches!(
        command(
            &["exclude", "remove", &old.id, "--scope", "all", "--apply"],
            &path,
            b"cancel\n"
        ),
        Err(Fault::Cancelled)
    ));
    desktop.remove_if_equal(&path, &old).unwrap();
    assert_eq!(Rules::read(&path).unwrap().list().len(), 1);
    assert!(desktop.for_scope("resources").covers(&file));
    assert!(!desktop.for_scope("files").covers(&file));
}
#[test]
fn interactive_disk_pages_reuse_a_single_desktop_index() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().canonicalize().unwrap();
    let root = dir.join("disk");
    fs::create_dir_all(root.join("sub")).unwrap();
    fs::write(root.join("sub/inside.dat"), b"under").unwrap();
    for i in 0..103 {
        fs::write(root.join(format!("row-{i}.txt")), b"x").unwrap();
    }
    let mut model = crate::disk::Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
    model
        .bind(crate::volumes::Source::capture(&root).unwrap())
        .unwrap();
    let home = model.home();
    let path = dir.join("config.json");
    let raw = root.to_str().unwrap();
    let first = data(&["disk", raw, "--json"], &path);
    assert_eq!(first["page"]["current"]["files"], home.current.files);
    assert_eq!(first["page"]["current"]["bytes"], home.current.bytes);
    assert_eq!(first["next"], 100);
    let next = data(&["disk", raw, "--offset", "100", "--json"], &path);
    assert_eq!(next["page"]["rows"].as_array().unwrap().len(), 4);
    assert!(next["next"].is_null());
    let opt = Options::parse(&args(&["disk", raw, "--interactive"]), Lang(false)).unwrap();
    let mut input = &b"next\nprev\nfind sub\ncd 1\nup\nclear\nquit\n"[..];
    let mut out = vec![];
    tree::browse(
        &model,
        &opt,
        &mut Console {
            input: &mut input,
            out: &mut out,
            lang: Lang(false),
        },
    )
    .unwrap();
    let text = String::from_utf8(out).unwrap();
    assert_eq!(text.matches("inside.dat").count(), 1);
    assert!(text.contains("Matches  104"));
}
#[test]
fn project_scan_finds_only_generated_files_and_preserves_every_source() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().canonicalize().unwrap();
    let path = dir.join("config.json");
    for name in [
        "pyproject.toml",
        "__pycache__/job.cpython-314.pyc",
        "job.py",
        ".git/config",
        "__pycache__/setup.py",
        "__pycache__/config.json",
    ] {
        let file = dir.join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, b"test").unwrap();
    }
    let report = data(&["project", dir.to_str().unwrap(), "--json"], &path);
    assert_eq!(report["plan"]["manifests"], json!(["pyproject.toml"]));
    assert_eq!(report["entries"], 1);
    assert_eq!(
        report["plan"]["inventory"]["rows"][0]["name"],
        "job.cpython-314.pyc"
    );
    assert_eq!(fs::read(dir.join("job.py")).unwrap(), b"test");
    assert!(!path.exists());
}
