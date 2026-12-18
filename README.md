# Vortex

**A local, read-only file explorer for Windows.** Find text across a project, see which file types occupy the most space, and review identical files and visually similar photos in separate queues.

[Thai quick start](docs/quickstart-th.md) · [Benchmark source](examples/benchmark.rs) · [Integration tests](tests/engine.rs) · [Build workflow](.github/workflows/ci.yml)

![Storage treemap and file explorer with synthetic data](docs/overview.png)

## Try it

Open **Vortex.exe** from the extracted Windows package. Keep the bundled WebView2 loader beside the executable. The desktop app requires Windows x64 and the Microsoft Edge WebView2 Runtime. The initial workspace uses labeled sample data.

1. Click **Choose folder** and select a project or photo directory. Alternatively, drop a directory onto the executable in Explorer.
2. Click a rectangle in **Storage map** to see the largest files of that type. Sort by name, folder, modification date or size.
3. Press **Ctrl K** to search across relative paths and indexed text. Select a result and use **Show in folder** to locate it.
4. Open **Duplicates** to compare equal-length, equal-hash files. Check **Similar images** separately for resized or lightly edited pictures. Treat visual matches as suggestions.
5. Use **Scan details** to inspect coverage. Refresh after changing files. Closing the process releases its in-memory index.

For a UI-only preview, open [ui/index.html](ui/index.html) from a local clone. The browser version uses synthetic data only. No network services, API keys or Node.js build are needed.

## Engineering

| Stage | Implementation | Design choice |
|---|---|---|
| Discovery | [WalkDir + Rust](src/lib.rs) | Collect sizes and relative paths. Skip symlinks and Windows reparse points. |
| Text | [Tantivy](src/content.rs) | Build an in-memory inverted index. Combine literal whole-word matches with case-insensitive path substrings. |
| Exact copies | [Rayon + BLAKE3](src/lib.rs) | Read only nonempty files sharing a size with another entry. Hash in 256 KiB chunks with a three-thread pool. |
| Similarity | [Image analysis](src/photos.rs) | Normalize orientation, compute a 64-bit difference hash, then filter by aspect ratio and mean RGB. |
| Desktop | [Tauri 2](src/desktop.rs) | A folder picker grants the scope for a scan. UI requests use row IDs. A cancelled scan retains the last completed workspace. |
| Visualization | [JavaScript and CSS](ui/app.js) | Partition rectangles recursively by file bytes. Paginate long lists and request thumbnails on demand. |

A visual match requires Hamming distance at most five. Splitting 64 bits into six non-overlapping bands guarantees at least one unchanged band at that distance. A candidate must still pass the full comparison against the group representative. This avoids joining dissimilar endpoints through a chain of weak matches. Many nearly uniform images can still produce large candidate buckets.

![Visual review queue with synthetic sample illustrations](docs/similar.png)

## Reproducible measurement

One local release run on Windows x64 with Rust 1.100.1 used 5,000 newly generated UTF-8 files totaling 5,280,000 bytes. The fixture contains 500 duplicate pairs. The scan took **1.252 s**. Across 200 single-term queries, median engine latency was **0.393 ms** and p95 was **0.413 ms**.

The scan includes enumeration, text indexing, duplicate hashing and grouping. The query timer covers the in-process search call, including path matching. File generation, UI debounce, rendering and IPC are excluded. The files were freshly written and likely cached. This is a small synthetic workload without images. Large media folders and slower storage can behave very differently.

```sh
cargo run --locked --release --example benchmark
```

## Build from source

Use a current stable Rust toolchain (edition 2024), WebView2 and Windows C++ build tools with the Windows SDK. The Windows build uses Tauri's embedded frontend. Visual Studio Build Tools and the MSVC Rust target are recommended. The portable build was also tested with x64 MinGW GCC.

```powershell
cargo build --release --locked
.\target\release\vortex.exe
cargo test --locked --release
cargo fmt --check
cargo clippy --locked --release --all-targets -- -D warnings
```

To exercise the native WebView and Rust command bridge, run the following from the repo root. The app exits automatically. Status 0 indicates a successful scan, rendered file list, duplicate group, text query and a JPEG preview when a PNG is present.

```powershell
$test = Start-Process -FilePath .\target\release\vortex.exe -ArgumentList 'tests/fixture','--self-test' -PassThru -Wait
$test.ExitCode
```

The engine can also run independently with `cargo test --locked --no-default-features`.

## Scope and limits

- Up to 100,000 file entries per scan. Scan details flags incomplete results. Unreadable entries and non-Unicode paths may be skipped.
- Full text covers common UTF-8 text and source formats up to 512 KiB each, with a 64 MiB total budget and up to 16 search terms. Other formats remain searchable by path. There is no OCR, PDF extraction or Thai word segmentation.
- JPEG, PNG, WebP and BMP files up to 40 MiB are candidates for visual analysis, subject to decoder and dimension limits. Heavy crops, rotation and exposure changes can affect matches.
- Duplicate size is a logical byte count. Hard links, compression, sparse files and filesystem metadata can change actual disk usage. No delete or automatic cleanup command is exposed.
- Scan trusted folders. The index represents a point in time. Size and modification-time checks can catch many changes but cannot provide an atomic filesystem snapshot.

Bundled frontend assets and their licenses are listed in [third-party notices](THIRD_PARTY_NOTICES.txt). Rust dependencies are pinned in [Cargo.lock](Cargo.lock).
