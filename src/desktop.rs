use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{Manager, State};
use vortex::machine::{Analysis, Inventory, Page, fixed_drives};
use vortex::{Progress, Report, Workspace};

type Reply<T> = Result<T, String>;
#[derive(Default)]
struct Session {
    scan: Option<Arc<Progress>>,
    loaded: Option<(PathBuf, Arc<Workspace>)>,
}
type Store = Mutex<Session>;
fn current(store: &Store) -> Reply<Arc<Workspace>> {
    store
        .lock()
        .unwrap()
        .loaded
        .as_ref()
        .map(|(_, ws)| ws.clone())
        .ok_or("กรุณาเลือกโฟลเดอร์ก่อน".into())
}
#[tauri::command]
async fn scan(store: State<'_, Store>, refresh: bool, startup: bool) -> Reply<Option<Report>> {
    let folder = if startup {
        let Some(folder) = std::env::args_os()
            .nth(1)
            .map(PathBuf::from)
            .filter(|path| path.is_dir())
        else {
            return Ok(None);
        };
        folder
    } else if refresh {
        store
            .lock()
            .unwrap()
            .loaded
            .as_ref()
            .ok_or("ยังไม่ได้เลือกโฟลเดอร์")?
            .0
            .clone()
    } else {
        let Some(folder) = rfd::AsyncFileDialog::new()
            .set_title("เลือกโฟลเดอร์ที่ต้องการสแกน")
            .pick_folder()
            .await
        else {
            return Ok(None);
        };
        folder.path().to_owned()
    };
    let progress = Arc::new(Progress::default());
    {
        let mut s = store.lock().unwrap();
        if s.scan.is_some() {
            return Err("กำลังสแกนอยู่".into());
        }
        s.scan = Some(progress.clone());
    }
    let root = folder.clone();
    let result =
        tauri::async_runtime::spawn_blocking(move || Workspace::scan(&root, &progress)).await;
    let mut session = store.lock().unwrap();
    session.scan = None;
    let ws = result
        .map_err(|_| "การสแกนหยุดลง")?
        .map_err(|e| e.to_string())?;
    let report = ws.report.clone();
    session.loaded = Some((folder, Arc::new(ws)));
    Ok(Some(report))
}
#[tauri::command]
async fn scan_computer(store: State<'_, Store>) -> Reply<Inventory> {
    let p = Arc::new(Progress::default());
    {
        let mut s = store.lock().unwrap();
        if s.scan.is_some() {
            return Err("มีการสแกนอยู่แล้ว".into());
        }
        s.scan = Some(p.clone())
    }
    let result =
        tauri::async_runtime::spawn_blocking(move || Workspace::inventory(&fixed_drives(), &p))
            .await;
    let mut s = store.lock().unwrap();
    s.scan = None;
    let (ws, summary) = result
        .map_err(|_| "การสแกนหยุดลง")?
        .map_err(|e| e.to_string())?;
    s.loaded = Some((PathBuf::new(), Arc::new(ws)));
    Ok(summary)
}
#[tauri::command]
fn displayed(window: tauri::WebviewWindow, store: State<Store>) -> Reply<()> {
    let ws = current(&store)?;
    let r = &ws.report;
    let title = if r.root.starts_with("ทั้งเครื่อง") {
        format!(
            "Vortex | {} | {} files | {} skipped | {} ms",
            r.root,
            r.files.len(),
            r.skipped,
            r.elapsed_ms
        )
    } else {
        "Vortex".to_string()
    };
    window.set_title(&title).map_err(|e| e.to_string())
}
#[tauri::command]
async fn computer_page(
    store: State<'_, Store>,
    query: String,
    filter: i32,
    order: String,
    page: usize,
    subset: Option<Vec<usize>>,
) -> Reply<Page> {
    let ws = current(&store)?;
    tauri::async_runtime::spawn_blocking(move || ws.page(&query, filter, &order, page, subset))
        .await
        .map_err(|_| "ไม่สามารถแสดงหน้านี้ได้".into())
}
#[tauri::command]
fn computer_entries(store: State<Store>, ids: Vec<usize>) -> Reply<Vec<(usize, vortex::Entry)>> {
    if ids.len() > 160 {
        return Err("เลือกไฟล์มากเกินไป".into());
    }
    let ws = current(&store)?;
    Ok(ids
        .into_iter()
        .filter_map(|i| ws.report.files.get(i).cloned().map(|row| (i, row)))
        .collect())
}
#[tauri::command]
async fn analyze_computer(store: State<'_, Store>, pictures: bool) -> Reply<Analysis> {
    let p = Arc::new(Progress::default());
    let ws = current(&store)?;
    {
        let mut s = store.lock().unwrap();
        if s.scan.is_some() {
            return Err("มีการสแกนอยู่แล้ว".into());
        }
        s.scan = Some(p.clone())
    }
    let result = tauri::async_runtime::spawn_blocking(move || ws.analyze(pictures, &p)).await;
    store.lock().unwrap().scan = None;
    result
        .map_err(|_| "การวิเคราะห์หยุดลง")?
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn progress(store: State<Store>) -> Option<[usize; 3]> {
    store.lock().unwrap().scan.as_ref().map(|p| p.status())
}
#[tauri::command]
fn cancel(store: State<Store>) {
    if let Some(p) = store.lock().unwrap().scan.as_ref() {
        p.cancel()
    }
}
#[tauri::command]
async fn search(store: State<'_, Store>, query: String) -> Reply<Vec<usize>> {
    let ws = current(&store)?;
    tauri::async_runtime::spawn_blocking(move || ws.search(&query))
        .await
        .map_err(|_| "การค้นหาหยุดลง")?
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn preview(store: State<'_, Store>, id: usize) -> Reply<tauri::ipc::Response> {
    let ws = current(&store)?;
    tauri::async_runtime::spawn_blocking(move || ws.preview(id))
        .await
        .map_err(|_| "การแสดงตัวอย่างหยุดลง")?
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn reveal(store: State<Store>, id: usize) -> Reply<()> {
    let path = current(&store)?.resolve(id).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        let raw = path.to_string_lossy();
        let normal = if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
            format!(r"\\{unc}")
        } else {
            raw.trim_start_matches(r"\\?\").to_owned()
        };
        std::process::Command::new("explorer.exe")
            .arg("/select,")
            .arg(normal)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    std::process::Command::new(if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    })
    .arg(path.parent().ok_or("ไม่พบโฟลเดอร์")?)
    .spawn()
    .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
async fn recycle_files(store: State<'_, Store>, rows: Vec<(usize, String)>) -> Reply<usize> {
    if startup_mode() == "test" {
        return Err("ปิดการลบในโหมดทดสอบ".into());
    }
    let ws = {
        let mut s = store.lock().unwrap();
        if s.scan.is_some() {
            return Err("โปรดรอให้การสแกนเสร็จก่อน".into());
        }
        let ws = s.loaded.as_ref().ok_or("เลือกโฟลเดอร์ก่อน")?.1.clone();
        s.scan = Some(Arc::new(Progress::default()));
        ws
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        std::thread::spawn(move || {
            let paths = crate::recycle::selected(&ws, &rows)?;
            crate::recycle::send(paths)
        })
        .join()
        .map_err(|_| "เปิดถังรีไซเคิลไม่ได้".to_owned())?
    })
    .await;
    store.lock().unwrap().scan = None;
    result.map_err(|_| "การย้ายไฟล์ขัดข้อง")?
}
#[tauri::command]
fn startup_mode() -> &'static str {
    if std::env::args_os()
        .nth(2)
        .is_some_and(|s| s == "--self-test")
    {
        "test"
    } else if std::env::args_os().nth(1).is_some_and(|v| v == "--all") {
        "all"
    } else if std::env::args_os().nth(1).is_some() {
        "folder"
    } else {
        "choose"
    }
}
#[tauri::command]
fn test_result(app: tauri::AppHandle, passed: bool) {
    if startup_mode() == "test" {
        app.exit(if passed { 0 } else { 2 })
    }
}
pub fn run() {
    if startup_mode() == "test" {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(35));
            std::process::exit(3);
        });
    }
    tauri::Builder::default()
        .manage(Store::default())
        .register_asynchronous_uri_scheme_protocol("vortexmedia", |ctx, req, responder| {
            let snapshot = current(&ctx.app_handle().state::<Store>());
            tauri::async_runtime::spawn_blocking(move || {
                let response = snapshot
                    .ok()
                    .and_then(|ws| crate::media::serve(&ws, &req).ok())
                    .unwrap_or_else(|| crate::media::failure(404));
                responder.respond(response);
            });
        })
        .invoke_handler(tauri::generate_handler![
            scan,
            scan_computer,
            analyze_computer,
            computer_page,
            computer_entries,
            displayed,
            progress,
            cancel,
            search,
            preview,
            reveal,
            recycle_files,
            startup_mode,
            test_result
        ])
        .run(tauri::generate_context!())
        .expect("เปิด Vortex ไม่สำเร็จ");
}
