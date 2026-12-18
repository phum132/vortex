//! Reproducible small-file benchmark. No existing user files are read.
use std::{fs, hint::black_box, time::Instant};
use tempfile::tempdir;
use vortex::{Progress, Workspace};

fn main() -> vortex::Result<()> {
    let root = tempdir()?;
    let count = 5000;
    for i in 0..count {
        let id = if i % 10 == 9 { i - 1 } else { i };
        let folder = root.path().join(format!("set-{:02}", i / 100));
        if i % 100 == 0 {
            fs::create_dir(&folder)?
        }
        let payload = format!("Reference {id:05} token{id:05} vortex storage test.\n").repeat(22);
        fs::write(folder.join(format!("report-{i:05}.txt")), payload)?;
    }
    let p = Progress::default();
    let s = Workspace::scan(root.path(), &p)?;
    assert_eq!(s.report.files.len(), count);
    assert_eq!(s.report.indexed, count);
    assert_eq!(s.report.duplicates.len(), 500);
    assert_eq!(s.search("token00008")?.len(), 2);
    let mut us = Vec::new();
    for i in 0..200 {
        let query = format!("token{:05}", i * 20);
        let start = Instant::now();
        let matches = black_box(s.search(&query)?);
        us.push(start.elapsed().as_micros());
        assert_eq!(matches.len(), 1);
    }
    us.sort_unstable();
    println!(
        "files={} bytes={} groups={} scan_ms={} query_p50_us={} query_p95_us={}",
        count,
        s.report.files.iter().map(|f| f.size).sum::<u64>(),
        s.report.duplicates.len(),
        s.report.elapsed_ms,
        us[99],
        us[189]
    );
    Ok(())
}
