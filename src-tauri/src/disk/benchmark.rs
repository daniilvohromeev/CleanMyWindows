// The regular test stays small. The larger fixture deliberately requires
// explicit selection. It never uses an existing user directory as input.
use super::*;
use std::time::Instant;

#[test]
fn same_tree_across_worker_counts() {
    let large = std::env::var("CMW_DISK_BENCH").as_deref() == Ok("1");
    let (folders, files, passes) = if large { (512, 128, 4) } else { (8, 64, 1) };
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    let mut byte_count = 0;
    for n in 0..folders {
        let path = root.join(format!("project{n}"));
        fs::create_dir(&path).unwrap();
        for index in 0..files {
            let len = (n + index) % 31 + 1;
            byte_count += len as u64;
            fs::write(path.join(format!("{index}.dat")), &[0u8; 32][..len]).unwrap();
        }
    }
    let stop = AtomicBool::new(false);
    let mut workers = [1, 2, 4, 8];
    for run in 0..passes {
        for &count in &workers {
            let mut first = None;
            let mut checked = 0;
            let start = Instant::now();
            let tree = Tree::scan_with_workers(
                &root,
                &stop,
                |n, _| {
                    if n > 0 {
                        first.get_or_insert_with(|| start.elapsed());
                    }
                    assert!(n >= checked);
                    checked = n;
                },
                count,
            )
            .unwrap();
            let elapsed = start.elapsed();
            assert_eq!(checked, folders * files);
            assert_eq!(tree.nodes[0].files as usize, checked);
            assert_eq!(tree.nodes[0].bytes, byte_count);
            assert_eq!(tree.nodes[0].skipped, 0);
            let mut matched = vec![false; files * folders];
            for node in tree.nodes.iter().filter(|n| n.children.is_none()) {
                let folder: usize = tree.nodes[node.parent]
                    .name
                    .strip_prefix("project")
                    .unwrap()
                    .parse()
                    .unwrap();
                let file: usize = node.name.strip_suffix(".dat").unwrap().parse().unwrap();
                assert!(folder < folders && file < files);
                let index = folder * files + file;
                assert!(!matched[index]);
                matched[index] = true;
                assert_eq!(node.bytes, ((folder + file) % 31 + 1) as u64);
            }
            assert!(matched.into_iter().all(|ok| ok));
            println!("run={run} workers={count} files={checked} bytes={byte_count} first_us={} total_us={}",first.unwrap().as_micros(),elapsed.as_micros());
        }
        workers.rotate_left(1);
    }
    let mut cancelled = None;
    let result = Tree::scan_with_workers(
        &root,
        &stop,
        |n, _| {
            if n > 0 && cancelled.is_none() {
                assert!(n < folders * files);
                cancelled = Some(Instant::now());
                stop.store(true, Ordering::Relaxed);
            }
        },
        4,
    );
    let delay = cancelled.unwrap().elapsed().as_micros();
    assert!(matches!(result,Err(message) if message=="Проверка остановлена"));
    println!("cancel_us={delay}");
}
// This benchmark deletes only files it creates under a new temporary root.
#[test]
fn review_and_remove_tree() {
    let large = std::env::var("CMW_DELETE_BENCH").as_deref() == Ok("1");
    let (folders, files, passes) = if large { (64, 128, 3) } else { (4, 8, 1) };
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    let project = root.join("Project");
    let branch = project.join("src").join("local").join("cache");
    for i in 0..folders {
        let path = branch.join(i.to_string());
        fs::create_dir_all(&path).unwrap();
        for j in 0..files {
            fs::write(path.join(format!("{j}.bin")), b"test").unwrap();
        }
    }
    fs::write(root.join("keep.txt"), b"keep").unwrap();
    let mut tree = Tree::scan(&root, &AtomicBool::new(false), |_, _| {}).unwrap();
    let page = tree.home();
    let id = page
        .rows
        .iter()
        .find(|row| row.name == "Project")
        .unwrap()
        .id;
    let mut ticket = String::new();
    for pass in 0..passes {
        let start = Instant::now();
        let review = tree.prepare_delete(&page.token, id).unwrap();
        println!(
            "review={pass} files={} folders={} ms={}",
            review.item.files,
            review.folders,
            start.elapsed().as_millis()
        );
        assert_eq!(review.item.files, (folders * files) as u64);
        assert_eq!(review.folders, folders + 4);
        ticket = review.ticket;
    }
    let start = Instant::now();
    let result = tree.delete(&page.token, &ticket).unwrap();
    println!(
        "removed={} folders={} ms={}",
        result.files,
        result.folders,
        start.elapsed().as_millis()
    );
    assert_eq!(result.error, None);
    assert_eq!(result.files, (folders * files) as u64);
    assert_eq!(result.folders, folders + 4);
    assert!(!project.try_exists().unwrap());
    assert_eq!(fs::read(root.join("keep.txt")).unwrap(), b"keep");
}
