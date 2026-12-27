use super::*;
fn stale(p: &Path) {
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, "old").unwrap();
    fs::File::options()
        .write(true)
        .open(p)
        .unwrap()
        .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(40 * 86400))
        .unwrap()
}
#[test]
fn no_evidence_no_deletion() {
    let d = tempfile::tempdir().unwrap();
    let b = d.path().canonicalize().unwrap();
    for path in [
        "Personal/Cache/a.bin",
        "Microsoft/Cache/b.bin",
        "Figma/Cache/report.pdf",
        "Figma/Profiles/cookie.bin",
        "Slack/Logs/old.log",
        "Zoom/Cache/app.exe",
        "Zoom/Cache/a.bin",
        "CrashDumps/explorer.exe.4.dmp",
    ] {
        stale(&b.join(path))
    }
    fs::write(b.join("Figma/Cache/new.tmp"), "recent").unwrap();
    let mut e = Evidence::default();
    e.active.insert("slack".into());
    e.previous.insert(fingerprint("Microsoft"));
    assert!(collect(&[b], &e, &AtomicBool::new(false))
        .unwrap()
        .files
        .is_empty());
}
#[test]
fn unlinked_junk_excludes_personal_data_recent_activity_and_live_apps() {
    let d = tempfile::tempdir().unwrap();
    let b = d.path().canonicalize().unwrap();
    for path in [
        "GoneTool/Cache/old.tmp",
        "GoneTool/Logs/error.log",
        "GoneTool/Cache/db.dat",
        "GoneTool/Cache/file.xlsx",
        "GoneTool/record.log",
        "LiveTool/Cache/a.tmp",
        "NewTool/Logs/a.log",
        "PortableTool/Cache/a.cache",
        "PortableTool/bin/start.exe",
        "MyPictures/old.jpg",
    ] {
        stale(&b.join(path))
    }
    fs::write(b.join("NewTool/config"), "recent").unwrap();
    let mut e = Evidence::default();
    e.active.insert("livetool".into());
    let scan =
        |e: &Evidence| collect(std::slice::from_ref(&b), e, &AtomicBool::new(false)).unwrap();
    let mut out = scan(&e);
    assert_eq!(out.files.len(), 2);
    assert!(out
        .files
        .iter()
        .all(|f| f.reason == UNLINKED && f.app == "GoneTool"));
    let ids = out.files.iter().map(|f| f.id.clone()).collect();
    e.active.insert("gonetool".into());
    assert_eq!(delete(&mut out.files, &ids, scan(&e)).success.len(), 0);
}
#[test]
fn rechecks_before_deleting() {
    let d = tempfile::tempdir().unwrap();
    let b = d.path().canonicalize().unwrap();
    for path in [
        "OldProduct/Cache/a.bin",
        "OldProduct/Logs/out.log",
        "CrashDumps/Removed.exe.455.dmp",
        "LostTool/Cache/old.tmp",
    ] {
        stale(&b.join(path))
    }
    let mut e = Evidence::default();
    e.previous.insert(fingerprint("OldProduct"));
    e.missing.insert("losttool".into());
    let scan =
        |e: &Evidence| collect(std::slice::from_ref(&b), e, &AtomicBool::new(false)).unwrap();
    let mut out = scan(&e);
    assert_eq!(out.files.len(), 4);
    let ids = out.files.iter().map(|r| r.id.clone()).collect();
    e.active.insert("oldproduct".into());
    fs::write(b.join("LostTool/Cache/old.tmp"), "edited").unwrap();
    assert_eq!(delete(&mut out.files, &ids, scan(&e)).success.len(), 1);
    assert!(b.join("OldProduct/Cache/a.bin").exists() && b.join("LostTool/Cache/old.tmp").exists());
}
#[test]
fn studio_titles_and_game_caches_are_independent() {
    let d = tempfile::tempdir().unwrap();
    let base = d.path().canonicalize().unwrap();
    for p in [
        "Forza Horizon 5/Saved/Logs/Session.log",
        "Forza Horizon 5/Saved/SaveGames/Cache/progress.tmp",
        "Forza Horizon 5/Media/ShaderCache/shader.bin",
        "Forza Horizon 5/ConnectedStorage/Cache/game.tmp",
        "Atelier Studios/Old Title/Player-prev.log",
        "Atelier Studios/Old Title/Saved/Crashes/crash.mdmp",
        "Atelier Studios/Live Title/Cache/old.tmp",
        "Atelier Studios/New Title/Saved/Logs/old.log",
        "Another Studios/Player.log",
        "Another Studios/Update/Temp/old.tmp",
        "Another Studios/Update/patch.msi.txt",
        "Another Studios/Assets/SaveGames/progress.bin",
    ] {
        stale(&base.join(p))
    }
    fs::write(base.join("Atelier Studios/New Title/recent"), "recent").unwrap();
    let mut e = Evidence::default();
    e.publishers.insert(key("Atelier Studios"));
    e.active.insert(key("LiveTitle"));
    let stop = AtomicBool::new(false);
    let run = |e: &Evidence| collect(std::slice::from_ref(&base), e, &stop).unwrap();
    let mut found = run(&e);
    let mut names: Vec<_> = found
        .files
        .iter()
        .map(|f| f.path.file_name().unwrap().to_str().unwrap())
        .collect();
    names.sort();
    assert_eq!(
        names,
        [
            "Player-prev.log",
            "Player.log",
            "Session.log",
            "crash.mdmp",
            "old.tmp",
            "shader.bin"
        ]
    );
    assert!(found
        .excluded
        .iter()
        .any(|f| f.reason == ACTIVE && f.path.ends_with("Live Title")));
    assert!(found
        .excluded
        .iter()
        .any(|f| f.reason == RECENT && f.path.ends_with("New Title")));
    let ids = found
        .files
        .iter()
        .filter(|f| f.app.starts_with("Forza"))
        .map(|f| f.id.clone())
        .collect();
    e.active.insert(key("ForzaHorizon5"));
    assert_eq!(delete(&mut found.files, &ids, run(&e)).success.len(), 0);
    assert!(base.join("Forza Horizon 5/Saved/Logs/Session.log").exists());
}
#[test]
fn package_cleanup_needs_explicit_absence_and_cache_location() {
    let d = tempfile::tempdir().unwrap();
    let base = d.path().canonicalize().unwrap();
    let pkg = base.join("Packages/Example.RacingTitle_123456789abcd");
    for p in [
        "LocalCache/Temp/a.tmp",
        "TempState/update.log",
        "LocalState/Cache/progress.tmp",
        "SystemAppData/wgs/Cache/a.tmp",
        "Settings/config.log",
        "LocalCache/Profile/Cache/b.tmp",
        "LocalCache/score.dat",
    ] {
        stale(&pkg.join(p))
    }
    stale(&base.join("Packages/Microsoft.Windows.Example_123456789abcd/TempState/b.tmp"));
    let run = |state: fn(&str) -> Option<bool>| {
        collect_with(
            std::slice::from_ref(&base),
            &Evidence::default(),
            &AtomicBool::new(false),
            30,
            state,
        )
        .unwrap()
    };
    let mut found = run(|_| Some(false));
    assert_eq!(found.files.len(), 2);
    let ids = found.files.iter().map(|r| r.id.clone()).collect();
    let registered = run(|_| Some(true));
    assert!(
        registered.files.is_empty() && registered.excluded.iter().all(|d| d.reason == REGISTERED)
    );
    assert!(delete(&mut found.files, &ids, registered)
        .success
        .is_empty());
    let uncertain = run(|_| None);
    assert!(
        uncertain.files.is_empty() && uncertain.excluded.iter().all(|d| d.reason == UNVERIFIED)
    );
}
#[test]
fn age_filter_and_ignored_profiles_are_explained() {
    let d = tempfile::tempdir().unwrap();
    let base = d.path().canonicalize().unwrap();
    stale(&base.join("NoTrash/SaveGames/data.sav"));
    stale(&base.join("SaveGames/Example/Cache/progress.tmp"));
    stale(&base.join("Profiles/Example/Logs/player.log"));
    stale(&base.join("PlainTool/readme.txt"));
    let p = base.join("PhotoTool/Updates/patch.tmp");
    stale(&p);
    fs::File::options()
        .write(true)
        .open(&p)
        .unwrap()
        .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(8 * 86400))
        .unwrap();
    let run = |days| {
        collect_with(
            std::slice::from_ref(&base),
            &Evidence::default(),
            &AtomicBool::new(false),
            days,
            registered,
        )
    };
    assert!(run(0).is_err());
    let report = run(30).unwrap();
    assert!(report.files.is_empty());
    for why in [PERSONAL, RECENT, UNKNOWN] {
        assert!(report.excluded.iter().any(|x| x.reason == why))
    }
    let short = run(7).unwrap();
    assert_eq!(short.files.len(), 1);
    assert_eq!(short.files[0].path, p);
    assert!(collect(&[base], &Evidence::default(), &AtomicBool::new(true)).is_err());
}
#[cfg(unix)]
#[test]
fn nested_links_block_the_profile() {
    let d = tempfile::tempdir().unwrap();
    let base = d.path().canonicalize().unwrap();
    stale(&base.join("ExampleTitle/Saved/Logs/a.log"));
    std::os::unix::fs::symlink(&base, base.join("ExampleTitle/link")).unwrap();
    let report = collect(&[base], &Evidence::default(), &AtomicBool::new(false)).unwrap();
    assert!(report.files.is_empty() && report.excluded[0].reason == UNSAFE);
}

#[test]
fn branch_selection_prunes_only_empty_owned_directories() {
    let d = tempfile::tempdir().unwrap();
    let base = d.path().canonicalize().unwrap();
    for file in [
        "Slay the Spire/Cache/v1/card.tmp",
        "Slay the Spire/Cache/v1/item.tmp",
        "Slay the Spire/Logs/errors.log",
        "OtherTool/Logs/keep.log",
    ] {
        stale(&base.join(file))
    }
    let scan = || {
        collect(
            std::slice::from_ref(&base),
            &Evidence::default(),
            &AtomicBool::new(false),
        )
        .unwrap()
    };
    let mut found = scan();
    let ids = found
        .files
        .iter()
        .filter(|f| f.path.ends_with("card.tmp"))
        .map(|f| f.id.clone())
        .collect();
    let first = delete(&mut found.files, &ids, scan());
    assert_eq!((first.success.len(), first.folders), (1, 0));
    assert!(base.join("Slay the Spire/Cache/v1/item.tmp").exists());
    let ids = found
        .files
        .iter()
        .filter(|f| f.app == "Slay the Spire")
        .map(|f| f.id.clone())
        .collect();
    let next = delete(&mut found.files, &ids, scan());
    assert_eq!((next.success.len(), next.folders), (2, 4));
    assert!(!base.join("Slay the Spire").exists());
    assert!(base.join("OtherTool/Logs/keep.log").exists());
}

#[test]
fn folder_cleanup_keeps_saves_new_files_and_shared_containers() {
    let d = tempfile::tempdir().unwrap();
    let base = d.path().canonicalize().unwrap();
    for path in [
        "Slay the Spire/Logs/log.log",
        "Slay the Spire/SaveGames/progress.sav",
        "CrashDumps/Removed.exe.455.dmp",
        "Example Studios/SoloGame/Logs/game.log",
        "Packages/Example.Title_123456789abcd/LocalCache/Nested/old.tmp",
        "AnotherTool/Cache/old.tmp",
    ] {
        stale(&base.join(path))
    }
    let scan = || {
        collect_with(
            std::slice::from_ref(&base),
            &Evidence::default(),
            &AtomicBool::new(false),
            30,
            |_| Some(false),
        )
        .unwrap()
    };
    let mut found = scan();
    assert!(found
        .files
        .iter()
        .any(|f| f.app == "Slay the Spire" && f.keep_root));
    let ids = found.files.iter().map(|f| f.id.clone()).collect();
    stale(&base.join("AnotherTool/Cache/unreviewed.tmp"));
    let result = delete(&mut found.files, &ids, scan());
    assert_eq!(result.success.len(), 5);
    for path in [
        "Slay the Spire/SaveGames/progress.sav",
        "CrashDumps",
        "Example Studios",
        "Packages/Example.Title_123456789abcd/LocalCache",
        "AnotherTool/Cache/unreviewed.tmp",
    ] {
        assert!(base.join(path).exists(), "{path}")
    }
    assert!(!base.join("Example Studios/SoloGame").exists());
}

#[test]
fn offline_libraries_block_uncertain_cleanup_and_owners_are_explained() {
    use crate::catalog::{Application, Catalog};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    stale(&root.join("UnknownTitle/Logs/session.log"));
    stale(&root.join("Slay the Spire/Cache/x.tmp"));
    let mut e = Evidence::default();
    e.active.insert(key("SlayTheSpire"));
    let mut result = collect(std::slice::from_ref(&root), &e, &AtomicBool::new(false)).unwrap();
    assert_eq!(result.files.len(), 1);
    let mut catalog = Catalog::default();
    catalog.apps.push(Application {
        name: "Slay the Spire".into(),
        source: "Steam".into(),
        ..Default::default()
    });
    catalog.offline.push(root.join("Unavailable"));
    result.annotate(catalog, &HashSet::new());
    assert!(result.files.is_empty());
    assert!(result
        .excluded
        .iter()
        .any(|e| e.proof.as_deref() == Some("Steam · Slay the Spire")));
    assert!(root.join("UnknownTitle/Logs/session.log").exists())
}
