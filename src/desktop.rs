use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::State;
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
        .ok_or("Choose a folder first.".into())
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
            .ok_or("No folder selected")?
            .0
            .clone()
    } else {
        let Some(folder) = rfd::AsyncFileDialog::new()
            .set_title("Choose a folder to scan")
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
            return Err("Already scanning".into());
        }
        s.scan = Some(progress.clone());
    }
    let root = folder.clone();
    let result =
        tauri::async_runtime::spawn_blocking(move || Workspace::scan(&root, &progress)).await;
    let mut session = store.lock().unwrap();
    session.scan = None;
    let ws = result
        .map_err(|_| "Scan stopped")?
        .map_err(|e| e.to_string())?;
    let report = ws.report.clone();
    session.loaded = Some((folder, Arc::new(ws)));
    Ok(Some(report))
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
        .map_err(|_| "Search stopped")?
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn preview(store: State<'_, Store>, id: usize) -> Reply<tauri::ipc::Response> {
    let ws = current(&store)?;
    tauri::async_runtime::spawn_blocking(move || ws.preview(id))
        .await
        .map_err(|_| "Preview stopped")?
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
    .arg(path.parent().ok_or("No parent")?)
    .spawn()
    .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn startup_mode() -> &'static str {
    if std::env::args_os()
        .nth(2)
        .is_some_and(|s| s == "--self-test")
    {
        "test"
    } else if std::env::args_os().nth(1).is_some() {
        "folder"
    } else {
        "sample"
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
        .invoke_handler(tauri::generate_handler![
            scan,
            progress,
            cancel,
            search,
            preview,
            reveal,
            startup_mode,
            test_result
        ])
        .run(tauri::generate_context!())
        .expect("Could not start Vortex");
}
