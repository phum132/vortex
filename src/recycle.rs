//! Validate the entire selection before scheduling any Windows shell operations.
use std::{collections::HashSet, path::PathBuf};
use vortex::Workspace;

pub fn selected(ws: &Workspace, rows: &[(usize, String)]) -> Result<Vec<PathBuf>, String> {
    if rows.is_empty() || rows.len() > 100 {
        return Err("เลือกได้ครั้งละ 1 ถึง 100 ไฟล์".into());
    }
    let mut seen = HashSet::new();
    rows.iter()
        .map(|(id, expected)| {
            let f = ws.report.files.get(*id).ok_or("ไม่พบไฟล์ในผลสแกน")?;
            if !seen.insert(*id) || f.path.to_str() != Some(expected.as_str()) {
                return Err("รายการไฟล์เปลี่ยนไป กรุณาสแกนอีกครั้ง".into());
            }
            let p = ws.resolve(*id).map_err(|e| e.to_string())?;
            if p.canonicalize().ok().as_ref() != Some(&p)
                || p.components().any(|part| {
                    let s = part.as_os_str().to_string_lossy();
                    s.ends_with(['.', ' ']) || s.eq_ignore_ascii_case("$Recycle.Bin")
                })
            {
                return Err("ข้ามพาธที่อาจอ้างถึงไฟล์อื่น".into());
            }
            Ok(p)
        })
        .collect()
}
#[cfg(windows)]
pub fn send(paths: Vec<PathBuf>) -> Result<usize, String> {
    use windows::{
        Win32::{Storage::FileSystem::GetDriveTypeW, System::Com::*, UI::Shell::*},
        core::HSTRING,
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }
    // A dedicated STA keeps the shell interfaces on the same thread.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|_| "เปิดบริการถังรีไซเคิลไม่ได้")?;
        let _apartment = Apartment;
        let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)
            .map_err(|_| "ติดต่อ Windows Explorer ไม่ได้")?;
        op.SetOperationFlags(
            FOFX_RECYCLEONDELETE
                | FOFX_ADDUNDORECORD
                | FOF_ALLOWUNDO
                | FOF_WANTNUKEWARNING
                | FOF_NO_CONNECTED_ELEMENTS
                | FOF_NOCONFIRMATION,
        )
        .map_err(|_| "ตั้งค่าถังรีไซเคิลไม่ได้")?;
        for path in &paths {
            let raw = path
                .to_str()
                .ok_or("ชื่อไฟล์ไม่ถูกต้อง")?
                .trim_start_matches(r"\\?\");
            if !raw.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                || raw.get(1..3) != Some(":\\")
                || raw.encode_utf16().count() >= 260
                || GetDriveTypeW(&HSTRING::from(&raw[..3])) != 3
            {
                return Err("ย้ายได้เฉพาะไฟล์ในไดรฟ์ภายในที่มีพาธสั้นกว่า 260 ตัวอักษร".into());
            }
            let mut info = SHQUERYRBINFO {
                cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
                ..Default::default()
            };
            SHQueryRecycleBinW(&HSTRING::from(&raw[..3]), &mut info)
                .map_err(|_| "ไดรฟ์นี้ไม่มีถังรีไซเคิลที่พร้อมใช้งาน")?;
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(raw), None)
                .map_err(|_| "Windows เปิดรายการไม่ได้")?;
            op.DeleteItem(&item, None).map_err(|_| "เตรียมย้ายไฟล์ไม่ได้")?;
        }
        op.PerformOperations()
            .map_err(|_| "ย้ายไม่ครบ กรุณาตรวจสอบถังรีไซเคิล")?;
        if op
            .GetAnyOperationsAborted()
            .map_err(|_| "ตรวจสอบผลไม่ได้")?
            .as_bool()
        {
            return Err("ยกเลิกหรือย้ายได้เพียงบางรายการ".into());
        }
        Ok(paths
            .iter()
            .filter(|p| matches!(p.try_exists(), Ok(false)))
            .count())
    }
}
#[cfg(not(windows))]
pub fn send(_: Vec<PathBuf>) -> Result<usize, String> {
    Err("รองรับถังรีไซเคิลบน Windows เท่านั้น".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use vortex::Progress;
    #[test]
    fn reject_invalid_or_stale_selection() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("test.txt");
        std::fs::write(&f, "unchanged").unwrap();
        let ws = Workspace::scan(d.path(), &Progress::default()).unwrap();
        let item = (0, "test.txt".to_string());
        assert!(selected(&ws, std::slice::from_ref(&item)).is_ok());
        assert!(selected(&ws, &[]).is_err());
        assert!(selected(&ws, &[(0, "../other.txt".to_string())]).is_err());
        assert!(selected(&ws, &[item.clone(), item.clone()]).is_err());
        std::fs::write(&f, "changed").unwrap();
        assert!(selected(&ws, &[item]).is_err());
        assert!(f.exists());
    }
    #[cfg(windows)]
    #[test]
    #[ignore = "Moves only a newly generated temporary test file into the Windows Recycle Bin"]
    fn windows_test_fixture_only() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("vortex-ทดสอบ-จำลอง.txt");
        std::fs::write(&file, "Vortex automated recycle test").unwrap();
        let ws = Workspace::scan(dir.path(), &Progress::default()).unwrap();
        let paths = selected(&ws, &[(0, "vortex-ทดสอบ-จำลอง.txt".into())]).unwrap();
        assert_eq!(send(paths).unwrap(), 1);
        assert!(!file.exists());
    }
}
