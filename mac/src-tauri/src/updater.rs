//! The in-app updater (spec 12): checks GitHub Releases (tags mac-v*), downloads DeskAuto.zip, verifies it against the
//! release's SHA256SUMS, and installs it only when its code signature names the same DeskAuto certificate as this
//! app (so a release from anyone else never replaces it). Permissions survive because the identity stays the same.

use crate::state::AppState;
use deskauto_core::update::{newer, sum_for, verify};
use serde_json::{json, Value};
use std::process::Command;
use tauri::{AppHandle, State};

const RELEASES: &str = "https://api.github.com/repos/hny287/deskAuto/releases";

async fn latest(state: &AppState) -> Result<Value, String> {
    let list: Vec<Value> = state.http.get(RELEASES).header("Accept", "application/vnd.github+json").send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
    list.into_iter().find(|r| r["tag_name"].as_str().is_some_and(|t| t.starts_with("mac-v")) && !r["draft"].as_bool().unwrap_or(false) && !r["prerelease"].as_bool().unwrap_or(false)).ok_or_else(|| "No release yet.".to_string())
}

fn asset<'a>(r: &'a Value, name: &str) -> Option<&'a str> {
    r["assets"].as_array()?.iter().find(|a| a["name"] == name)?["browser_download_url"].as_str()
}

#[tauri::command]
pub async fn update_check(state: State<'_, AppState>) -> Result<Value, String> {
    let r = latest(&state).await?;
    let tag = r["tag_name"].as_str().unwrap_or("");
    Ok(json!({ "current": env!("CARGO_PKG_VERSION"), "latest": tag.trim_start_matches("mac-v"), "newer": newer(tag, env!("CARGO_PKG_VERSION")), "notes": r["body"] }))
}

/// The SHA-1 of the leaf certificate this app is signed with (codesign --extract-certificates), to pin updates to it.
fn leaf_hash(app: &std::path::Path) -> Option<String> {
    let dir = std::env::temp_dir().join(format!("deskauto-certs-{}", std::process::id()));
    std::fs::create_dir_all(&dir).ok()?;
    let prefix = dir.join("c");
    Command::new("/usr/bin/codesign").arg("-d").arg(format!("--extract-certificates={}", prefix.display())).arg(app).output().ok()?;
    let der = std::fs::read(dir.join("c0")).ok()?;
    let _ = std::fs::remove_dir_all(&dir);
    let out = Command::new("/usr/bin/openssl").args(["dgst", "-sha1", "-hex"]).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).spawn().ok().and_then(|mut c| {
        use std::io::Write;
        c.stdin.take()?.write_all(&der).ok()?;
        c.wait_with_output().ok()
    })?;
    String::from_utf8_lossy(&out.stdout).split('=').nth(1).map(|h| h.trim().to_uppercase()).filter(|h| h.len() == 40)
}

/// The new bundle's signature is valid, intact, and made with exactly this app's certificate (not just its name).
fn same_signer(current: &std::path::Path, new_app: &std::path::Path) -> Result<(), String> {
    let pin = leaf_hash(current).ok_or("This copy of DeskAuto is not signed, so it cannot check updates: download the new version instead.")?;
    let ok = Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(format!("-R=certificate leaf = H\"{pin}\""))
        .arg(new_app)
        .status()
        .map_err(|e| e.to_string())?
        .success();
    if ok { Ok(()) } else { Err("The update is not signed with DeskAuto's certificate: not installed.".into()) }
}

#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let r = latest(&state).await?;
    let tag = r["tag_name"].as_str().unwrap_or("");
    if !newer(tag, env!("CARGO_PKG_VERSION")) {
        return Err("DeskAuto is up to date.".into());
    }
    let (zip_url, sums_url) = (asset(&r, "DeskAuto.zip").ok_or("The release has no DeskAuto.zip.")?, asset(&r, "SHA256SUMS").ok_or("The release has no SHA256SUMS.")?);
    let zip = state.http.get(zip_url).send().await.map_err(|e| e.to_string())?.bytes().await.map_err(|e| e.to_string())?;
    let sums = state.http.get(sums_url).send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
    verify(&zip, &sum_for(&sums, "DeskAuto.zip").ok_or("SHA256SUMS does not list DeskAuto.zip.")?)?;
    let dir = std::env::temp_dir().join(format!("deskauto-update-{tag}"));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("DeskAuto.zip"), &zip).map_err(|e| e.to_string())?;
    let ok = Command::new("/usr/bin/ditto").args(["-x", "-k"]).arg(dir.join("DeskAuto.zip")).arg(&dir).status().map_err(|e| e.to_string())?.success();
    let new_app = dir.join("DeskAuto.app");
    if !ok || !new_app.exists() {
        return Err("Could not unpack the update.".into());
    }
    let current = std::env::current_exe().map_err(|e| e.to_string())?.ancestors().nth(3).ok_or("Cannot find DeskAuto.app")?.to_path_buf();
    same_signer(&current, &new_app)?;
    let _ = Command::new("/usr/bin/xattr").args(["-dr", "com.apple.quarantine"]).arg(&new_app).status();
    let old = dir.join("DeskAuto-old.app");
    std::fs::rename(&current, &old).map_err(|e| format!("Could not replace the app: {e}"))?;
    if let Err(e) = std::fs::rename(&new_app, &current) {
        let _ = std::fs::rename(&old, &current);
        return Err(format!("Could not install the update: {e}"));
    }
    let _ = Command::new("/usr/bin/open").args(["-n"]).arg(&current).spawn();
    app.exit(0);
    Ok(())
}
