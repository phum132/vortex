# Vortex

[**อ่านฉบับภาษาไทย**](README.th.md) · [English quick start](docs/quickstart-en.md) · [คู่มือใช้งาน](docs/quickstart-th.md) · [Portfolio PDF 🇹🇭](docs/portfolio-th.pdf)

[![Vortex Windows](https://github.com/phum132/vortex/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/phum132/vortex/actions/workflows/ci.yml)

**Find the files taking up space on Windows.** Vortex maps storage by file type, finds duplicate files across drives and groups similar photos. Preview pictures and seek through videos before deciding which copies to keep. Rust runs the scans locally. The Tauri 2 desktop app has a Thai interface.

**ค้นหาว่าอะไรใช้พื้นที่ในเครื่อง** Vortex แสดงแผนที่ขนาดไฟล์ ตรวจสำเนาข้ามไดรฟ์ และจัดกลุ่มภาพที่คล้ายกัน เปิดดูรูปหรือเลื่อนดูคลิปก่อนเลือกไฟล์ที่จะย้ายไปถังรีไซเคิล โปรแกรมประมวลผลในเครื่องและไม่มีการลบอัตโนมัติ

![Vortex overview with a storage treemap and the largest files in the demo dataset](docs/overview.png)

## Try it · เริ่มใช้งาน

**Preview with sample data.** Download the source ZIP, extract it and open [ui/index.html](ui/index.html) in a browser. Search for `typography`, inspect the results and try the selection controls. This preview uses synthetic data and cannot change local files.

**ทดลองด้วยข้อมูลจำลอง** แตก ZIP ซอร์สโค้ดแล้วเปิด [ui/index.html](ui/index.html) ในเบราว์เซอร์ ลองค้นคำว่า `typography` หรือคลิกแผนที่สีเพื่อดูไฟล์แต่ละประเภท การลบในหน้าทดลองมีผลเฉพาะกับรายการจำลอง

**Windows x64.** Sign in to GitHub, open a successful [Windows build](https://github.com/phum132/vortex/actions/workflows/ci.yml) and download **Vortex-Windows-x64** under **Artifacts** while available. Extract the entire ZIP and launch `vortex.exe`. The desktop app requires Microsoft Edge WebView2 Runtime. You can also [build from source](#build-and-test).

**ใช้งานกับไฟล์จริง** เข้าสู่ระบบ GitHub แล้วเปิด [Actions](https://github.com/phum132/vortex/actions/workflows/ci.yml) เลือกรอบที่ผ่าน ดาวน์โหลด **Vortex-Windows-x64** ในส่วน **Artifacts** แล้วแตก ZIP ให้ครบก่อนเปิด `vortex.exe` ดูขั้นตอนใน [คู่มือภาษาไทย](docs/quickstart-th.md)

| Goal · เป้าหมาย | Desktop controls · วิธีใช้ |
|---|---|
| Find a large video · หาไฟล์วิดีโอขนาดใหญ่ | Close the folder picker, select **ทั้งเครื่อง** (all fixed drives), then **วิดีโอ** (video). Click a filename to play it. |
| Search inside text · ค้นข้อความในไฟล์ | Use **เลือกโฟลเดอร์** (choose folder), press **Ctrl K** and type a phrase such as `ใบเสนอราคา`. |
| Find copies · ตรวจไฟล์ซ้ำ | After a drive scan, open **ไฟล์ซ้ำ** and click **เริ่มตรวจไฟล์ซ้ำ** to compare file contents. |
| Review similar photos · เทียบภาพคล้าย | Open **ภาพคล้ายกัน** and click **เริ่มเปรียบเทียบภาพ** in drive mode. Inspect the originals before choosing any files. |

![Video player and file inspection controls with a sample clip](docs/video.png)

## Why two scan modes?

A storage map only needs paths, sizes and timestamps. Reading every file to build a text index or compare photos would delay that first view. Vortex separates these operations when scanning an entire PC.

| | Folder · เลือกโฟลเดอร์ | All fixed drives · ทั้งเครื่อง |
|---|---|---|
| Scope | Up to 100,000 files under one folder | Accessible files on Windows fixed drives, limited by available memory |
| Search | Paths and supported UTF-8 text | File names and paths across drives |
| Duplicate and photo checks | Run during the scan | Start either check separately and cancel it if needed |
| Results | Folder report | Rust keeps the inventory in memory and sends 40 rows per page |

Both modes skip reparse points and offline files. The drive scan also skips the Recycle Bin and System Volume Information. A skipped entry can represent an entire directory. View per-drive counts under **รายละเอียดการสแกน**.

## Inside the code

| Component | Implementation |
|---|---|
| [Drive inventory](src/machine.rs) | Enumerates fixed drives and sorts by size. Filtered views can select just the requested page of a different sort order. |
| [Text search](src/content.rs) | Builds an in-memory Tantivy index. Literal matching preserves Thai combining marks and works without spaces between words. Supported UTF-8 input is capped at 512 KiB per file and 64 MiB per scan. |
| [Duplicate detection](src/lib.rs) | Groups non-empty files by length before reading contents. Three Rayon workers stream candidates through BLAKE3 in 256 KiB chunks. |
| [Photo comparison](src/photos.rs) | Compares 64 brightness differences, average color and aspect ratio. Splitting the bits into six bands lets the app find candidates within five bit differences because at least one band must match. |
| [Media previews](src/media.rs) | Serves video ranges of up to 2 MiB to WebView2 so users can seek without loading an entire movie. |
| [Desktop bridge](src/desktop.rs) and [UI](ui/app.js) | Tauri commands connect Rust workers to a JavaScript interface with progress, cancellation, a storage treemap and paginated results. |
| [Recycle Bin](src/recycle.rs) | Rechecks the selected paths, sizes and modification times before submitting up to 100 files to Windows Shell. |

**Review before removing files.** Similarity is an estimate. Even exact copies can be required by different applications. Keep system files in place, verify the selected paths and cancel if Windows warns of permanent deletion. Summed file sizes can differ from the disk space recovered.

![Similar photo groups in the synthetic demo](docs/similar.png)

## Reproducible benchmark

One Windows x64 release run on Rust 1.100.1 scanned **5,000 generated UTF-8 files** (5.28 MB) in **1.292 s** and found **500 of 500 duplicate pairs**. Across 200 queries the median search time was **0.395 ms** and the 95th percentile was **0.441 ms**.

The [benchmark](examples/benchmark.rs) creates temporary text files and measures the Rust engine. The files may be cached. These timings exclude IPC and screen rendering, and do not predict the cost of a drive or media scan.

## Build and test

Use stable Rust with edition 2024 support, Visual Studio C++ Build Tools, the Windows SDK and WebView2. The frontend is bundled directly from `ui/` and needs no Node.js build.

~~~powershell
git clone https://github.com/phum132/vortex.git
cd vortex
cargo fmt --check
cargo clippy --locked --release --all-targets -- -D warnings
cargo test --release --locked
cargo build --release --locked
cargo run --release --locked --example benchmark
.\target\release\vortex.exe
~~~

Launch with `--all` to start a drive inventory immediately. To test the Rust and WebView2 integration with the bundled fixtures, run the following from the repository root. Exit code 0 indicates success. The self-test disables file removal.

~~~powershell
$test = Start-Process -FilePath .\target\release\vortex.exe -ArgumentList 'tests/fixture','--self-test' -PassThru -Wait
$test.ExitCode
~~~

[Engine tests](tests/engine.rs) · [Windows CI](.github/workflows/ci.yml) · [Dependency versions](Cargo.lock) · [Third-party notices](THIRD_PARTY_NOTICES.txt)
