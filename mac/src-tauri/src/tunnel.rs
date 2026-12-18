//! Reaching the MCP server from AI apps on the web (spec 12.5): a Cloudflare quick tunnel, ngrok or Tailscale Funnel,
//! using the tool if it is installed (brew install cloudflared / ngrok, or the Tailscale app). The tunnel runs while
//! the app runs and its address is shown in Settings › AI apps.

use std::io::BufRead;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct Tunnel {
    child: Mutex<Option<Child>>,
    url: Mutex<Option<String>>,
}

fn which(name: &str) -> Option<String> {
    ["/opt/homebrew/bin", "/usr/local/bin", "/Applications/Tailscale.app/Contents/MacOS"].iter().map(|d| format!("{d}/{name}")).find(|p| std::path::Path::new(p).exists())
}

pub fn url(app: &AppHandle) -> Option<String> {
    app.state::<Tunnel>().url.lock().unwrap().clone()
}

/// Switch the tunnel: "cloudflare", "ngrok", "tailscale" or "local" (none).
pub fn set(app: &AppHandle, kind: &str, port: u16) -> Result<(), String> {
    let t = app.state::<Tunnel>();
    if let Some(mut c) = t.child.lock().unwrap().take() {
        let _ = c.kill();
    }
    *t.url.lock().unwrap() = None;
    let local = format!("http://127.0.0.1:{port}");
    let (bin, args, from_stderr): (&str, Vec<String>, bool) = match kind {
        "local" => return Ok(()),
        "cloudflare" => ("cloudflared", vec!["tunnel".into(), "--no-autoupdate".into(), "--url".into(), local], true),
        "ngrok" => ("ngrok", vec!["http".into(), port.to_string(), "--log".into(), "stdout".into(), "--log-format".into(), "logfmt".into()], false),
        "tailscale" => ("tailscale", vec!["funnel".into(), port.to_string()], false),
        other => return Err(format!("Unknown tunnel {other}.")),
    };
    let path = which(bin).ok_or_else(|| format!("{bin} is not installed. Install it (brew install {bin}) and try again."))?;
    let mut child = Command::new(path).args(&args).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let out = if from_stderr { child.stderr.take().map(|s| Box::new(s) as Box<dyn std::io::Read + Send>) } else { child.stdout.take().map(|s| Box::new(s) as Box<dyn std::io::Read + Send>) };
    *t.child.lock().unwrap() = Some(child);
    if let Some(out) = out {
        let app = app.clone();
        std::thread::spawn(move || {
            for line in std::io::BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(u) = line.split_whitespace().find_map(|w| w.trim_start_matches("url=").strip_prefix("https://").map(|r| format!("https://{}", r.trim_matches('"').trim_matches('|')))) {
                    if u.contains("trycloudflare.com") || u.contains("ngrok") || u.contains(".ts.net") {
                        let full = format!("{}/mcp", u.trim_end_matches('/'));
                        *app.state::<Tunnel>().url.lock().unwrap() = Some(full.clone());
                        let _ = app.emit("tunnel", full);
                    }
                }
            }
        });
    }
    Ok(())
}
