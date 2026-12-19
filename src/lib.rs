//! Read-only, in-memory workspace. The UI receives relative paths and opaque row IDs.
mod content;
pub mod machine;
mod photos;
use content::Content;
use rayon::prelude::*;
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use walkdir::WalkDir;

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub const FILE_LIMIT: usize = 100_000;
const PHOTO_LIMIT: u64 = 40 * 1024 * 1024;
const STEP_INDEX: usize = 2;

#[derive(Default)]
pub struct Progress {
    stage: AtomicUsize,
    current: AtomicUsize,
    total: AtomicUsize,
    cancelled: AtomicBool,
}
impl Progress {
    pub fn status(&self) -> [usize; 3] {
        [
            self.stage.load(Relaxed),
            self.current.load(Relaxed),
            self.total.load(Relaxed),
        ]
    }
    pub fn cancel(&self) {
        self.cancelled.store(true, Relaxed)
    }
    fn check(&self) -> Result<()> {
        if self.cancelled.load(Relaxed) {
            return Err("ยกเลิกการสแกนแล้ว".into());
        }
        Ok(())
    }
    fn begin(&self, stage: usize, total: usize) {
        self.current.store(0, Relaxed);
        self.total.store(total, Relaxed);
        self.stage.store(stage, Relaxed);
    }
    fn tick(&self) {
        self.current.fetch_add(1, Relaxed);
    }
}
#[derive(Serialize, Clone)]
pub struct Entry {
    pub path: PathBuf,
    pub size: u64,
    pub modified: u64,
    #[serde(skip)]
    stamp: Option<SystemTime>,
}
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub root: String,
    pub files: Vec<Entry>,
    pub duplicates: Vec<Vec<usize>>,
    pub similar: Vec<Vec<usize>>,
    pub skipped: usize,
    pub hash_errors: usize,
    pub photo_errors: usize,
    pub indexed: usize,
    pub text_skipped: usize,
    pub truncated: bool,
    pub elapsed_ms: u128,
}
pub struct Workspace {
    root: PathBuf,
    pub report: Report,
    content: Option<Content>,
}
#[cfg(windows)]
fn special(m: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    // Reparse points, offline placeholders and recall-on-data-access items.
    m.file_attributes() & (0x400 | 0x1000 | 0x400000) != 0
}
#[cfg(not(windows))]
fn special(m: &fs::Metadata) -> bool {
    m.is_symlink()
}

impl Entry {
    fn unchanged(&self, root: &Path) -> bool {
        let p = root.join(&self.path);
        fs::symlink_metadata(&p).is_ok_and(|m| {
            m.is_file() && !special(&m) && m.len() == self.size && m.modified().ok() == self.stamp
        }) && p.canonicalize().is_ok_and(|actual| {
            if root.as_os_str().is_empty() {
                actual.to_string_lossy().trim_start_matches(r"\\?\")
                    == p.to_string_lossy().trim_start_matches(r"\\?\")
            } else {
                actual.starts_with(root)
            }
        })
    }
    fn hash(&self, root: &Path, progress: &Progress) -> Result<blake3::Hash> {
        progress.check()?;
        if !self.unchanged(root) {
            return Err("ไฟล์มีการเปลี่ยนแปลง".into());
        }
        let mut f = File::open(root.join(&self.path))?;
        let mut buffer = vec![0; 256 * 1024];
        let mut state = blake3::Hasher::new();
        let mut read = 0;
        loop {
            progress.check()?;
            let n = f.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            read += n as u64;
            if read > self.size {
                return Err("ขนาดไฟล์เพิ่มขึ้น".into());
            }
            state.update(&buffer[..n]);
        }
        if read != self.size || !self.unchanged(root) {
            return Err("ไฟล์มีการเปลี่ยนแปลง".into());
        }
        Ok(state.finalize())
    }
}

impl Workspace {
    pub fn search(&self, q: &str) -> Result<Vec<usize>> {
        let needle = q.trim().to_lowercase();
        if needle.len() > 1024 {
            return Err("คำค้นหายาวเกินไป".into());
        }
        let mut ids = match &self.content {
            Some(c) => c.find(&needle)?,
            None => vec![],
        };
        ids.extend(
            self.report
                .files
                .iter()
                .enumerate()
                .filter(|(_, f)| f.path.to_string_lossy().to_lowercase().contains(&needle))
                .map(|(i, _)| i),
        );
        ids.sort_unstable();
        ids.dedup();
        Ok(ids)
    }
    pub fn resolve(&self, id: usize) -> Result<PathBuf> {
        let f = self.report.files.get(id).ok_or("ไม่พบไฟล์นี้")?;
        if !f.unchanged(&self.root) {
            return Err("ไฟล์มีการเปลี่ยนแปลง กรุณาสแกนโฟลเดอร์นี้อีกครั้ง".into());
        }
        if self.root.as_os_str().is_empty() {
            return Ok(f.path.canonicalize()?);
        }
        Ok(self.root.join(&f.path))
    }
    pub fn preview(&self, id: usize) -> Result<Vec<u8>> {
        let p = self.resolve(id)?;
        if self.report.files[id].size > PHOTO_LIMIT || !photos::supported(&p) {
            return Err("ไม่สามารถแสดงตัวอย่าง".into());
        }
        photos::thumbnail(&p)
    }
    pub fn scan(folder: &Path, progress: &Progress) -> Result<Self> {
        let start = Instant::now();
        let root = folder.canonicalize()?;
        if !root.is_dir() {
            return Err("กรุณาเลือกโฟลเดอร์".into());
        }
        let mut files = vec![];
        let mut skipped = 0;
        let mut truncated = false;
        progress.begin(1, 0);
        let mut walk = WalkDir::new(&root).follow_links(false).into_iter();
        while let Some(item) = walk.next() {
            progress.check()?;
            let Ok(e) = item else {
                skipped += 1;
                continue;
            };
            let Ok(m) = e.metadata() else {
                skipped += 1;
                if e.file_type().is_dir() {
                    walk.skip_current_dir()
                }
                continue;
            };
            if special(&m) || e.file_type().is_symlink() {
                if m.is_dir() {
                    walk.skip_current_dir()
                }
                skipped += 1;
                continue;
            }
            if !m.is_file() {
                continue;
            }
            if files.len() == FILE_LIMIT {
                truncated = true;
                break;
            }
            let path = e.path().strip_prefix(&root)?.to_owned();
            if path.to_str().is_none() {
                skipped += 1;
                continue;
            }
            let stamp = m.modified().ok();
            let modified = stamp
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            files.push(Entry {
                path,
                size: m.len(),
                modified,
                stamp,
            });
            progress.tick();
        }
        files.sort_by(|a, b| a.path.cmp(&b.path));
        let (content, indexed, text_skipped) = Content::build(&root, &files, progress)?;
        let mut sizes = HashMap::new();
        for f in &files {
            *sizes.entry(f.size).or_insert(0usize) += 1;
        }
        let candidates: Vec<_> = (0..files.len())
            .filter(|&i| files[i].size > 0 && sizes[&files[i].size] > 1)
            .collect();
        let pool = rayon::ThreadPoolBuilder::new().num_threads(3).build()?;
        progress.begin(3, candidates.len());
        let hashes: Vec<_> = pool.install(|| {
            candidates
                .par_iter()
                .map(|&i| {
                    let hash = files[i].hash(&root, progress).ok();
                    progress.tick();
                    (i, hash)
                })
                .collect()
        });
        progress.check()?;
        let mut hash_errors = 0;
        let mut by_hash: HashMap<_, Vec<usize>> = HashMap::new();
        for (i, h) in hashes {
            if let Some(h) = h {
                by_hash.entry(h).or_default().push(i)
            } else {
                hash_errors += 1
            }
        }
        let mut duplicates: Vec<_> = by_hash.into_values().filter(|g| g.len() > 1).collect();
        duplicates.sort_by_key(|g| {
            (
                std::cmp::Reverse(files[g[0]].size.saturating_mul(g.len() as u64 - 1)),
                g[0],
            )
        });
        let mut redundant = HashSet::new();
        for g in &duplicates {
            // Prefer an entry with an image extension as each group's representative.
            let keep = g
                .iter()
                .find(|&&i| photos::supported(&files[i].path))
                .unwrap_or(&g[0]);
            redundant.extend(g.iter().filter(|i| *i != keep).copied());
        }
        let pictures: Vec<_> = (0..files.len())
            .filter(|i| !redundant.contains(i) && photos::supported(&files[*i].path))
            .collect();
        progress.begin(4, pictures.len());
        let fingerprints = pool.install(|| {
            pictures
                .par_iter()
                .filter_map(|&i| {
                    let f = &files[i];
                    let fp = if progress.check().is_ok()
                        && f.size <= PHOTO_LIMIT
                        && f.unchanged(&root)
                    {
                        photos::fingerprint(&root.join(&f.path)).ok()
                    } else {
                        None
                    };
                    progress.tick();
                    fp.map(|v| (i, v))
                })
                .collect::<Vec<_>>()
        });
        progress.check()?;
        let photo_errors = pictures.len() - fingerprints.len();
        let similar = photos::clusters(fingerprints);
        progress.check()?;
        let report = Report {
            root: folder.to_string_lossy().into_owned(),
            files,
            duplicates,
            similar,
            skipped,
            truncated,
            hash_errors,
            photo_errors,
            indexed,
            text_skipped,
            elapsed_ms: start.elapsed().as_millis(),
        };
        Ok(Self {
            root,
            report,
            content: Some(content),
        })
    }
}
