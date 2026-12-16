// Desktop shell: shows the built React app in WebView2 and does the native work (scheduling, Claude CLI, Anki files, screenshots).
pub mod anki;
pub mod claude;
pub mod srs;

use serde_json::Value;
use tauri::webview::NewWindowResponse;
use tauri::{WebviewUrl, WebviewWindowBuilder};

pub(crate) fn nanos() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn claude_status() -> Result<Value, String> {
    blocking(claude::status).await
}

#[tauri::command]
async fn claude_generate(req: claude::Req) -> Result<Value, String> {
    blocking(move || claude::call(req, true)).await
}

#[tauri::command]
async fn claude_ask(req: claude::Req) -> Result<Value, String> {
    blocking(move || claude::call(req, false)).await
}

/// The file arrives as the raw request body, not JSON.
#[tauri::command]
async fn read_apkg(request: tauri::ipc::Request<'_>) -> Result<Value, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Expected the file's bytes.".into()) };
    let bytes = bytes.clone();
    Ok(match blocking(move || anki::read(&bytes)).await? {
        Ok(data) => serde_json::json!({ "ok": true, "data": data }),
        Err(error) => serde_json::json!({ "ok": false, "error": error }),
    })
}

#[tauri::command]
fn srs_repeat(card: srs::Card, now: i64, opts: srs::Opts) -> Result<[srs::Card; 4], String> {
    srs::repeat(&card, now, &opts)
}

#[tauri::command]
async fn srs_optimize(logs: Vec<srs::Log>, relearning: usize) -> Result<Vec<f32>, String> {
    blocking(move || srs::optimize(&logs, relearning)).await?
}

/// PNG of the whole window's page, in device pixels; the app crops it to the box.
#[tauri::command]
async fn capture(window: tauri::WebviewWindow) -> Result<String, String> {
    let (tx, rx) = std::sync::mpsc::channel::<Result<Vec<u8>, String>>();
    window.with_webview(move |pw| capture_webview(pw, tx)).map_err(|e| e.to_string())?;
    let png = blocking(move || rx.recv_timeout(std::time::Duration::from_secs(10))).await?.map_err(|_| "Nothing was captured.".to_string())??;
    use base64::Engine;
    Ok(base64::engine::general_purpose::STANDARD.encode(png))
}

#[cfg(windows)]
fn capture_webview(pw: tauri::webview::PlatformWebview, tx: std::sync::mpsc::Sender<Result<Vec<u8>, String>>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use webview2_com::CapturePreviewCompletedHandler;
    use windows::Win32::UI::Shell::{IStream_Read, IStream_Reset, IStream_Size, SHCreateMemStream};
    let Some(stream) = (unsafe { SHCreateMemStream(None) }) else {
        let _ = tx.send(Err("Nothing was captured.".into()));
        return;
    };
    let (s, done) = (stream.clone(), tx.clone());
    let handler = CapturePreviewCompletedHandler::create(Box::new(move |res| {
        let png = res.and_then(|_| unsafe {
            let n = IStream_Size(&s)? as usize;
            IStream_Reset(&s)?;
            let mut buf = vec![0u8; n];
            IStream_Read(&s, buf.as_mut_ptr().cast(), n as u32)?;
            Ok(buf)
        });
        let _ = done.send(png.map_err(|e| e.to_string()));
        Ok(())
    }));
    let started = unsafe { pw.controller().CoreWebView2().and_then(|wv| wv.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &handler)) };
    if let Err(e) = started {
        let _ = tx.send(Err(e.to_string()));
    }
}

#[cfg(not(windows))]
fn capture_webview(_: tauri::webview::PlatformWebview, tx: std::sync::mpsc::Sender<Result<Vec<u8>, String>>) {
    let _ = tx.send(Err("Screenshots only work on Windows.".into()));
}

/// Pages of the app itself (tauri://localhost, or http://tauri.localhost on Windows).
fn is_app(url: &tauri::Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

/// Links in cards open in the browser, never inside the app.
fn open_external(url: &tauri::Url) {
    if url.scheme() == "https" {
        #[cfg(windows)]
        let _ = std::process::Command::new("explorer").arg(url.as_str()).spawn();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Margin")
                .inner_size(1200.0, 840.0)
                .min_inner_size(380.0, 500.0)
                .background_color(tauri::window::Color(11, 12, 16, 255))
                // Coding cards run user code in this worker: allow eval there, block network and everything else.
                .on_web_resource_request(|req, res| {
                    let name = req.uri().path().rsplit('/').next().unwrap_or("");
                    if name.starts_with("runner.worker-") && name.ends_with(".js") {
                        res.headers_mut().insert(
                            "content-security-policy",
                            tauri::http::HeaderValue::from_static("default-src 'none'; script-src 'self' 'unsafe-eval'"),
                        );
                    }
                })
                .on_navigation(|url| {
                    let ok = is_app(url);
                    if !ok {
                        open_external(url);
                    }
                    ok
                })
                .on_new_window(|url, _| {
                    open_external(&url);
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![claude_status, claude_generate, claude_ask, read_apkg, srs_repeat, srs_optimize, capture])
        .run(tauri::generate_context!())
        .expect("error while running Margin");
}
