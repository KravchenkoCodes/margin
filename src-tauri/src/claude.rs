// Makes cards and answers through the local Claude Code CLI, so it runs on the user's Claude plan login.
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const NOT_INSTALLED: &str = "Claude Code is not installed. Install it from claude.com/code, run `claude` once and log in with your Claude account.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Req {
    pub system: String,
    pub prompt: String,
    pub model: String,
    pub schema: Option<String>,
    pub pdf_base64: Option<String>,
    pub image_base64: Option<String>,
}

/// Flags for every headless call. Read only; no MCP servers, user hooks or CLAUDE.md files.
/// Never add --allowedTools Read: it pre-approves any path. Without it, reads stay inside the temp folder.
pub fn args(model: &str, system_file: &Path) -> Vec<String> {
    let mut a: Vec<String> = ["-p", "--output-format", "json", "--system-prompt-file"].map(String::from).to_vec();
    a.push(system_file.to_string_lossy().into());
    a.extend(["--model", model, "--tools", "Read", "--strict-mcp-config", "--setting-sources", "project", "--no-session-persistence"].map(String::from));
    if model.contains("opus") || model.contains("fable") {
        a.extend(["--fallback-model", "sonnet"].map(String::from));
    }
    a
}

fn bin() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default();
    let local = Path::new(&home).join(".local").join("bin").join(if cfg!(windows) { "claude.exe" } else { "claude" });
    if local.exists() { local } else { "claude".into() }
}

struct Out {
    ok: bool,
    stdout: String,
    stderr: String,
}

fn run(args: &[String], input: &str, cwd: Option<&Path>, timeout: Duration) -> std::io::Result<Out> {
    let mut cmd = Command::new(bin());
    cmd.args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    cmd.env_remove("ANTHROPIC_API_KEY"); // never bill an API key by accident: Claude Code then uses the plan login
    if let Some(d) = cwd {
        cmd.current_dir(d);
    }
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000); // no console window
    let mut p = cmd.spawn()?;
    let mut stdin = p.stdin.take().unwrap();
    let input = input.to_owned();
    std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let read = |mut r: Box<dyn Read + Send>| {
        std::thread::spawn(move || {
            let mut s = Vec::new();
            let _ = r.read_to_end(&mut s);
            String::from_utf8_lossy(&s).into_owned()
        })
    };
    let (out, err) = (read(Box::new(p.stdout.take().unwrap())), read(Box::new(p.stderr.take().unwrap())));
    let start = Instant::now();
    let status = loop {
        if let Some(s) = p.try_wait()? {
            break Some(s);
        }
        if start.elapsed() > timeout {
            let _ = p.kill();
            let _ = p.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    Ok(Out { ok: status.is_some_and(|s| s.success()), stdout: out.join().unwrap_or_default(), stderr: err.join().unwrap_or_default() })
}

pub fn status() -> Value {
    match run(&["--version".into()], "", None, Duration::from_secs(20)) {
        Ok(r) if r.ok => json!({ "ok": true, "version": r.stdout.replace("(Claude Code)", "").trim() }),
        Ok(r) if !r.stderr.trim().is_empty() => json!({ "ok": false, "error": r.stderr.trim() }),
        _ => json!({ "ok": false, "error": NOT_INSTALLED }),
    }
}

fn cut(s: &str) -> String {
    s.trim().chars().take(400).collect()
}

fn failed(out: &Value, fallback: &str) -> Value {
    let msg = out["result"].as_str().filter(|s| !s.is_empty()).or(out["subtype"].as_str()).unwrap_or(fallback);
    let low = msg.to_lowercase();
    let auth = ["login", "log in", "auth", "credential"].iter().any(|k| low.contains(k));
    json!({ "ok": false, "error": if auth { format!("{msg} Run `claude` in a terminal and log in.") } else { cut(msg) } })
}

/// One headless Claude Code call in a throwaway folder holding only what Claude may read.
/// `structured` picks the JSON-schema output (cards) instead of the text reply (Ask).
pub fn call(req: Req, structured: bool) -> Value {
    let dir = std::env::temp_dir().join(format!("recall-{}-{}", std::process::id(), crate::nanos()));
    let res = (|| -> Result<Value, String> {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let system = dir.join("system.txt");
        std::fs::write(&system, &req.system).map_err(|e| e.to_string())?;
        let b64 = base64::engine::general_purpose::STANDARD;
        for (data, name) in [(&req.pdf_base64, "lecture.pdf"), (&req.image_base64, "selection.png")] {
            if let Some(d) = data {
                std::fs::write(dir.join(name), b64.decode(d).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            }
        }
        let mut a = args(&req.model, &system);
        if structured {
            a.extend(["--json-schema".into(), req.schema.clone().unwrap_or_default()]);
        }
        let r = run(&a, &req.prompt, Some(&dir), Duration::from_secs(15 * 60)).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound { NOT_INSTALLED.to_string() } else { e.to_string() }
        })?;
        let Ok(out) = serde_json::from_str::<Value>(&r.stdout) else {
            let msg = cut(if r.stderr.trim().is_empty() { &r.stdout } else { &r.stderr });
            return Ok(json!({ "ok": false, "error": if msg.is_empty() { "Claude Code exited without a reply.".into() } else { msg } }));
        };
        let data = if structured { &out["structured_output"] } else { &out["result"] };
        let empty = data.is_null() || data.as_str() == Some("");
        Ok(if out["is_error"].as_bool() == Some(true) || empty {
            failed(&out, "Claude Code did not return a reply.")
        } else {
            json!({ "ok": true, "data": data })
        })
    })();
    let _ = std::fs::remove_dir_all(&dir);
    res.unwrap_or_else(|e| json!({ "ok": false, "error": e }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flags_stay_read_only() {
        let a = args("claude-opus-5-5", Path::new("s.txt"));
        assert!(!a.iter().any(|x| x.contains("allowedTools")));
        assert_eq!(a[a.iter().position(|x| x == "--tools").unwrap() + 1], "Read");
        assert!(a.ends_with(&["--fallback-model".into(), "sonnet".into()]));
        assert!(!args("claude-haiku-5-5", Path::new("s.txt")).contains(&"--fallback-model".into()));
    }

    #[test]
    fn explains_login_errors() {
        let e = failed(&json!({ "result": "Invalid API key · Please run /login" }), "x");
        assert!(e["error"].as_str().unwrap().ends_with("Run `claude` in a terminal and log in."));
        assert_eq!(failed(&json!({ "subtype": "error_max_turns" }), "x")["error"], "error_max_turns");
    }
}
