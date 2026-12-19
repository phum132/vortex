//! Read-only media requests served inside the WebView without a listening socket.
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
};
use tauri::http::{Request, Response, StatusCode};
use vortex::Workspace;
const CHUNK: u64 = 2 * 1024 * 1024;
const MAX_IMAGE: u64 = 40 * 1024 * 1024;

fn span(range: Option<&str>, len: u64) -> Option<(u64, u64)> {
    if len == 0 {
        return None;
    }
    let Some(raw) = range else {
        return Some((0, len.min(CHUNK) - 1));
    };
    let (start, end) = raw.strip_prefix("bytes=")?.split_once('-')?;
    let (from, to) = if start.is_empty() {
        let suffix = end.parse::<u64>().ok()?;
        if suffix == 0 {
            return None;
        }
        (len.saturating_sub(suffix), len - 1)
    } else {
        (
            start.parse().ok()?,
            if end.is_empty() {
                len - 1
            } else {
                end.parse::<u64>().ok()?.min(len - 1)
            },
        )
    };
    if from > to || from >= len {
        return None;
    }
    Some((from, to.min(from.saturating_add(CHUNK - 1))))
}
pub fn failure(status: u16) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Cache-Control", "no-store")
        .body(vec![])
        .unwrap()
}
pub fn serve(ws: &Workspace, request: &Request<Vec<u8>>) -> vortex::Result<Response<Vec<u8>>> {
    let head = request.method() == "HEAD";
    if !head && request.method() != "GET" {
        return Ok(failure(405));
    }
    let id: usize = request
        .uri()
        .path()
        .strip_prefix('/')
        .ok_or("No id")?
        .parse()?;
    let path = ws.resolve(id)?;
    let mime = match path
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "ogv" => "video/ogg",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => return Ok(failure(415)),
    };
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    let image = mime.starts_with("image/");
    if image && len > MAX_IMAGE {
        return Ok(failure(413));
    }
    if len == 0 || len != ws.report.files[id].size {
        return Ok(failure(409));
    }
    let range = request
        .headers()
        .get("range")
        .map(|v| v.to_str())
        .transpose()?;
    let mut r = Response::builder()
        .header("Accept-Ranges", "bytes")
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .header("Content-Type", mime);
    let (from, to) = if image || head {
        (0, len - 1)
    } else if let Some(pair) = span(range, len) {
        pair
    } else {
        return Ok(r
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header("Content-Range", format!("bytes */{len}"))
            .body(vec![])?);
    };
    if !image && !head && (range.is_some() || to + 1 < len) {
        r = r
            .status(StatusCode::PARTIAL_CONTENT)
            .header("Content-Range", format!("bytes {from}-{to}/{len}"));
    }
    let count = to - from + 1;
    let mut bytes = vec![];
    if !head {
        file.seek(SeekFrom::Start(from))?;
        bytes.resize(count as usize, 0);
        file.read_exact(&mut bytes)?;
    }
    Ok(r.header("Content-Length", count).body(bytes)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn correct_inclusive_ranges() {
        assert_eq!(span(Some("bytes=7-9"), 10), Some((7, 9)));
        assert_eq!(span(Some("bytes=-4"), 10), Some((6, 9)));
        assert_eq!(span(Some("bytes=5-"), 10), Some((5, 9)));
        assert_eq!(span(Some("bytes=5-99"), 10), Some((5, 9)));
        assert_eq!(span(Some("bytes=0-"), CHUNK * 5), Some((0, CHUNK - 1)));
        for bad in [
            "bytes=-0",
            "bytes=7-3",
            "bytes=10-",
            "bytes=0-1,5-8",
            "other",
        ] {
            assert_eq!(span(Some(bad), 10), None)
        }
    }
    #[test]
    fn stream_only_selected_media() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.mp4"), b"abcdefgh").unwrap();
        std::fs::write(d.path().join("b.txt"), b"unrelated").unwrap();
        let ws = Workspace::scan(d.path(), &vortex::Progress::default()).unwrap();
        let req = |path: &str, range: &str| {
            Request::builder()
                .uri(path)
                .header("Range", range)
                .body(vec![])
                .unwrap()
        };
        let r = serve(&ws, &req("/0", "bytes=2-4")).unwrap();
        assert_eq!(r.status(), 206);
        assert_eq!(r.headers()["Content-Range"], "bytes 2-4/8");
        assert_eq!(r.body(), b"cde");
        assert_eq!(serve(&ws, &req("/0", "bytes=8-")).unwrap().status(), 416);
        assert_eq!(serve(&ws, &req("/1", "bytes=0-")).unwrap().status(), 415);
        assert!(serve(&ws, &req("/2", "bytes=0-")).is_err());
        assert!(serve(&ws, &req("/x/y", "bytes=0-")).is_err());
    }
}
