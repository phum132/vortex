//! Full-disk inventory. Keep paths in Rust and return only the visible rows.
use super::*;
use std::cmp::Reverse;

pub fn fixed_drives() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        use windows::{
            Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives},
            core::HSTRING,
        };
        let mask = unsafe { GetLogicalDrives() };
        (0..26)
            .filter(|i| mask & (1u32 << i) != 0)
            .map(|i| format!("{}:\\", (b'A' + i) as char))
            .filter(|p| unsafe { GetDriveTypeW(&HSTRING::from(p)) } == 3)
            .map(PathBuf::from)
            .collect()
    }
    #[cfg(not(windows))]
    Vec::new()
}

fn category(path: &Path) -> usize {
    let e = path
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match e.as_str() {
        "mov" | "mp4" | "mkv" | "avi" | "webm" | "wmv" | "m4v" | "flv" | "mts" | "ogv" => 0,
        "jpeg" | "jpg" | "png" | "gif" | "bmp" | "svg" | "heic" | "avif" | "webp" | "psd"
        | "tiff" | "tif" | "raw" | "dng" => 1,
        "zip" | "rar" | "tar" | "gz" | "7z" | "bz2" | "xz" | "zst" | "iso" => 2,
        "doc" | "docx" | "xls" | "xlsx" | "csv" | "txt" | "md" | "pdf" | "ppt" | "pptx" | "rtf"
        | "epub" | "odt" => 3,
        "mp3" | "wav" | "flac" | "aac" | "m4a" | "ogg" | "opus" | "aiff" | "wma" => 4,
        "rs" | "toml" | "java" | "py" | "ts" | "tsx" | "js" | "mjs" | "go" | "html" | "css"
        | "json" | "yaml" | "yml" | "c" | "cpp" | "h" | "jsx" | "sql" | "sh" | "xml" => 5,
        _ => 6,
    }
}
#[derive(Serialize)]
pub struct Drive {
    root: String,
    count: usize,
    skipped: usize,
    bytes: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    root: String,
    machine: bool,
    count: usize,
    skipped: usize,
    totals: [[u64; 2]; 7],
    drives: Vec<Drive>,
    files: Vec<Entry>,
    elapsed_ms: u128,
}
#[derive(Serialize)]
pub struct Page {
    count: usize,
    bytes: u64,
    rows: Vec<(usize, Entry)>,
}
#[derive(Serialize)]
pub struct Analysis {
    groups: Vec<Vec<usize>>,
    extra: u64,
    errors: usize,
}
impl Workspace {
    pub fn inventory(roots: &[PathBuf], progress: &Progress) -> Result<(Self, Inventory)> {
        if roots.is_empty() {
            return Err("ไม่พบไดรฟ์ภายในเครื่อง".into());
        }
        let start = Instant::now();
        progress.begin(1, 0);
        let mut drives = vec![];
        let mut files = vec![];
        let mut totals = [[0u64; 2]; 7];
        for drive in roots {
            let mut info = Drive {
                root: drive.display().to_string(),
                count: 0,
                bytes: 0,
                skipped: 0,
            };
            let mut todo = vec![drive.clone()];
            while let Some(dir) = todo.pop() {
                progress.check()?;
                let Ok(list) = fs::read_dir(&dir) else {
                    info.skipped += 1;
                    continue;
                };
                for child in list {
                    progress.check()?;
                    let Ok(child) = child else {
                        info.skipped += 1;
                        continue;
                    };
                    // On Windows DirEntry reuses the attributes from directory enumeration.
                    let Ok(m) = child.metadata() else {
                        info.skipped += 1;
                        continue;
                    };
                    if special(&m) || m.is_symlink() {
                        info.skipped += 1;
                        continue;
                    }
                    let path = child.path();
                    if m.is_dir() {
                        if child.file_name().eq_ignore_ascii_case("$Recycle.Bin")
                            || child
                                .file_name()
                                .eq_ignore_ascii_case("System Volume Information")
                        {
                            info.skipped += 1;
                            continue;
                        }
                        todo.push(path);
                        continue;
                    }
                    if !m.is_file() || path.to_str().is_none() {
                        info.skipped += 1;
                        continue;
                    }
                    let stamp = m.modified().ok();
                    let modified = stamp
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map_or(0, |t| t.as_secs());
                    let size = m.len();
                    let bucket = &mut totals[category(&path)];
                    bucket[0] += 1;
                    bucket[1] = bucket[1].saturating_add(size);
                    info.count += 1;
                    info.bytes = info.bytes.saturating_add(size);
                    files.push(Entry {
                        path,
                        size,
                        modified,
                        stamp,
                    });
                    progress.tick()
                }
            }
            drives.push(info)
        }
        progress.begin(5, files.len());
        files.sort_unstable_by_key(|f| Reverse(f.size));
        progress.check()?;
        let root = format!(
            "ทั้งเครื่อง · {}",
            drives
                .iter()
                .map(|d| d.root.trim_end_matches('\\'))
                .collect::<Vec<_>>()
                .join("  ")
        );
        let skipped = drives.iter().map(|d| d.skipped).sum();
        let elapsed_ms = start.elapsed().as_millis();
        let inventory = Inventory {
            root: root.clone(),
            machine: true,
            count: files.len(),
            skipped,
            totals,
            drives,
            files: files.iter().take(6).cloned().collect(),
            elapsed_ms,
        };
        let report = Report {
            root,
            files,
            duplicates: vec![],
            similar: vec![],
            skipped,
            hash_errors: 0,
            photo_errors: 0,
            indexed: 0,
            text_skipped: 0,
            truncated: false,
            elapsed_ms,
        };
        Ok((
            Self {
                root: PathBuf::new(),
                report,
                content: None,
            },
            inventory,
        ))
    }
    pub fn page(
        &self,
        query: &str,
        filter: i32,
        order: &str,
        page: usize,
        subset: Option<Vec<usize>>,
    ) -> Page {
        let files = &self.report.files;
        let needle = query.to_lowercase().replace('/', "\\");
        let mut hits: Vec<_> = subset.unwrap_or_else(|| (0..files.len()).collect());
        hits.retain(|&i| {
            files.get(i).is_some_and(|f| {
                (filter < 0 || category(&f.path) == filter as usize)
                    && (needle.is_empty()
                        || f.path.to_string_lossy().to_lowercase().contains(&needle))
            })
        });
        let count = hits.len();
        let bytes = hits.iter().map(|&i| files[i].size).sum();
        let offset = page.saturating_mul(40);
        let cmp = |&a: &usize, &b: &usize| {
            let f = &files[a];
            let g = &files[b];
            let key = match order.trim_start_matches('-') {
                "name" => f.path.file_name().cmp(&g.path.file_name()),
                "dir" => f.path.parent().cmp(&g.path.parent()),
                "date" => g.modified.cmp(&f.modified),
                _ => g.size.cmp(&f.size),
            }
            .then(a.cmp(&b));
            if order.starts_with('-') {
                key.reverse()
            } else {
                key
            }
        };
        if offset < count {
            if order != "size" || self.content.is_some() {
                if offset > 0 {
                    hits.select_nth_unstable_by(offset, cmp);
                }
                let rest = &mut hits[offset..];
                if rest.len() > 40 {
                    rest.select_nth_unstable_by(40, cmp);
                }
                let n = rest.len().min(40);
                rest[..n].sort_unstable_by(cmp)
            } else if !hits.is_sorted() {
                hits.sort_unstable()
            }
        }
        let rows = hits
            .into_iter()
            .skip(offset)
            .take(40)
            .map(|i| (i, files[i].clone()))
            .collect();
        Page { count, bytes, rows }
    }
    pub fn analyze(&self, pictures: bool, progress: &Progress) -> Result<Analysis> {
        let files = &self.report.files;
        let mut candidates = vec![];
        if pictures {
            candidates.extend(
                (0..files.len())
                    .filter(|&i| photos::supported(&files[i].path) && files[i].size > 0),
            )
        } else {
            // Whole-machine inventories are sorted by descending length.
            candidates.extend((0..files.len()).filter(|&i| {
                files[i].size > 0
                    && ((i > 0 && files[i].size == files[i - 1].size)
                        || (i + 1 < files.len() && files[i].size == files[i + 1].size))
            }))
        }
        let pool = rayon::ThreadPoolBuilder::new().num_threads(3).build()?;
        progress.begin(if pictures { 4 } else { 3 }, candidates.len());
        if pictures {
            let images = pool.install(|| {
                candidates
                    .par_iter()
                    .filter_map(|&i| {
                        let f = &files[i];
                        let fp = if progress.check().is_ok()
                            && f.size <= PHOTO_LIMIT
                            && f.unchanged(&self.root)
                        {
                            photos::fingerprint(&f.path).ok()
                        } else {
                            None
                        };
                        progress.tick();
                        fp.map(|v| (i, v))
                    })
                    .collect::<Vec<_>>()
            });
            progress.check()?;
            let errors = candidates.len() - images.len();
            return Ok(Analysis {
                groups: photos::clusters(images),
                extra: 0,
                errors,
            });
        }
        let mut groups = vec![];
        let mut errors = 0;
        // Bound working memory even for folders containing millions of same-size files.
        for block in candidates.chunk_by(|&a, &b| files[a].size == files[b].size) {
            progress.check()?;
            let mut digests: HashMap<_, Vec<usize>> = HashMap::new();
            for batch in block.chunks(384) {
                progress.check()?;
                let hashes = pool.install(|| {
                    batch
                        .par_iter()
                        .map(|&i| {
                            let h = files[i].hash(&self.root, progress).ok();
                            progress.tick();
                            (i, h)
                        })
                        .collect::<Vec<_>>()
                });
                for (i, h) in hashes {
                    if let Some(h) = h {
                        digests.entry(h).or_default().push(i)
                    } else {
                        errors += 1
                    }
                }
            }
            groups.extend(digests.into_values().filter(|g| g.len() > 1))
        }
        let bytes = |g: &Vec<usize>| files[g[0]].size.saturating_mul(g.len() as u64 - 1);
        groups.sort_by_key(|g| (Reverse(bytes(g)), g[0]));
        let extra = groups.iter().map(bytes).sum();
        Ok(Analysis {
            groups,
            extra,
            errors,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn combines_drives_and_matches_across_roots() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        for d in [&a, &b] {
            fs::write(d.path().join("รูป.txt"), "cross-volume").unwrap();
        }
        for n in 0..45 {
            fs::write(b.path().join(format!("notes{n:02}.txt")), vec![0; n + 20]).unwrap()
        }
        let p = Progress::default();
        // The runner's TEMP may use an 8.3 alias. Real drive enumeration
        // starts at a volume root and always yields expanded child names.
        let roots = [
            a.path().canonicalize().unwrap(),
            b.path().canonicalize().unwrap(),
        ];
        let (ws, r) = Workspace::inventory(&roots, &p).unwrap();
        assert_eq!((r.count, r.drives.len(), r.totals[3][0]), (47, 2, 47));
        assert_eq!(ws.page("รูป", 3, "name", 0, None).count, 2);
        assert_eq!(ws.page("", -1, "size", 1, None).rows.len(), 7);
        assert_eq!(ws.page("", -1, "-size", 0, None).rows[0].1.size, 12);
        let result = ws.analyze(false, &p).unwrap();
        assert_eq!(result.groups.len(), 1);
        assert_eq!(result.extra, 12);
        assert!(ws.resolve(result.groups[0][0]).unwrap().is_file());
        p.cancel();
        assert!(Workspace::inventory(&[a.path().to_path_buf()], &p).is_err());
    }
}
