use image::{Rgb, RgbImage};
use std::fs;
use tempfile::tempdir;
use vortex::{Progress, Workspace};

#[test]
fn thai_substrings_preserve_tone_marks() {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join("trip.md"), "ภาพถ่ายริมแม่น้ำเจ้าพระยา และคลิป HD").unwrap();
    let ws = Workspace::scan(dir.path(), &Progress::default()).unwrap();
    assert_eq!(ws.search("แม่น้ำ").unwrap(), vec![0]);
    assert_eq!(ws.search("คลิป HD").unwrap(), vec![0]);
    assert!(ws.search("แม่นำ").unwrap().is_empty());
}

#[test]
fn refresh_discovers_new_content_and_ignores_empty_copies() {
    let d = tempdir().unwrap();
    let p = Progress::default();
    let path = d.path().join("quarterly.md");
    fs::write(&path, "copper ocean").unwrap();
    let before = Workspace::scan(d.path(), &p).unwrap();
    fs::write(&path, "indigo lights").unwrap();
    let after = Workspace::scan(d.path(), &p).unwrap();
    assert_eq!(before.search("copper").unwrap(), vec![0]);
    assert!(after.search("copper").unwrap().is_empty());
    assert_eq!(after.search("indigo lights").unwrap(), vec![0]);
    assert!(after.search("indigo ocean").unwrap().is_empty());
    assert!(after.search(&"x".repeat(1025)).is_err());
}
#[test]
fn finds_content_and_copies_without_mutation() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("archive")).unwrap();
    for path in ["alpha.TXT", "archive/สำเนา.txt"] {
        fs::write(root.join(path), "Discovery cobalt").unwrap()
    }
    fs::write(root.join("other.txt"), "Discovery copper").unwrap();
    fs::write(root.join("zero"), "").unwrap();
    fs::write(root.join("empty"), "").unwrap();
    let s = Workspace::scan(root, &Progress::default()).unwrap();
    assert_eq!(s.report.files.len(), 5);
    assert_eq!(s.report.indexed, 3);
    assert_eq!(s.report.duplicates.len(), 1);
    let ids = s.search("COBALT discovery").unwrap();
    assert_eq!(ids.len(), 2);
    assert_eq!(ids, s.report.duplicates[0]);
    assert_eq!(s.search("สำเนา").unwrap().len(), 1);
    assert_eq!(s.search("alpha").unwrap().len(), 1);
    assert_eq!(s.search("discovery").unwrap().len(), 3);
    let path = s.resolve(ids[0]).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "Discovery cobalt");
    fs::write(&path, "changed").unwrap();
    assert!(s.resolve(ids[0]).is_err());
    assert!(s.resolve(9999).is_err());
}
#[test]
fn similar_and_exact_are_distinct() {
    let d = tempdir().unwrap();
    let root = d.path();
    for (name, n) in [("a.png", 64), ("b.png", 128)] {
        RgbImage::from_fn(n, n, |x, y| {
            Rgb([((x * 240) / n) as u8, ((y * 240) / n) as u8, 70])
        })
        .save(root.join(name))
        .unwrap()
    }
    fs::copy(root.join("a.png"), root.join("c.png")).unwrap();
    RgbImage::from_pixel(64, 64, Rgb([240, 0, 0]))
        .save(root.join("red.png"))
        .unwrap();
    fs::write(root.join("broken.png"), b"not a png").unwrap();
    let s = Workspace::scan(root, &Progress::default()).unwrap();
    assert_eq!(s.report.similar, vec![vec![0, 1]]);
    assert_eq!(s.report.duplicates, vec![vec![0, 3]]);
    assert_eq!(s.report.photo_errors, 1);
    assert!(s.preview(0).unwrap().starts_with(&[255, 216]));
}
#[test]
fn empty_and_cancel() {
    let dir = tempdir().unwrap();
    let p = Progress::default();
    assert!(
        Workspace::scan(dir.path(), &p)
            .unwrap()
            .report
            .files
            .is_empty()
    );
    p.cancel();
    assert!(Workspace::scan(dir.path(), &p).is_err());
}
#[test]
fn ignores_binary_and_large_text() {
    let d = tempdir().unwrap();
    fs::write(d.path().join("oversize.txt"), vec![97u8; 524289]).unwrap();
    fs::write(d.path().join("binary.txt"), [255u8, 12, 0]).unwrap();
    let s = Workspace::scan(d.path(), &Progress::default()).unwrap();
    assert_eq!(s.report.indexed, 0);
    assert_eq!(s.report.text_skipped, 2);
    assert_eq!(s.search("txt").unwrap().len(), 2);
}
