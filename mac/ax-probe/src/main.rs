//! deskauto-ax: look at a Mac app the way DeskAuto does. Dumps become test fixtures (core/tests/fixtures).
//!
//!   deskauto-ax apps                          running apps and their windows
//!   deskauto-ax read [window|front] [--full] [--json out.tree.json]
//!   deskauto-ax act [window|front] <text> press|set=<value>   read, then act on the first line containing <text>
//!   deskauto-ax recheck [window|front] <text> read, wait for Enter (change the app meanwhile), re-check that element
//!   deskauto-ax menu <app-name> "File › Export › PDF…"   press a menu item by path, without opening menus
//!   deskauto-ax type [window|front] <text-of-field-line> <text>   type the way DeskAuto does (value, caret, paste, keys)
//!   deskauto-ax click [window|front] <text> [--drive]             post a click (Background unless --drive)
//!   deskauto-ax shot [window|front] out.png                       screenshot, password fields blacked out
//!   deskauto-ax tap                                               print input events for 10 s (ours are tagged)

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("deskauto-ax {}: macOS only", deskauto_core::VERSION);
    std::process::exit(2);
}

#[cfg(target_os = "macos")]
fn main() {
    if let Err(e) = mac::run(std::env::args().skip(1).collect()) {
        eprintln!("deskauto-ax: {e}");
        std::process::exit(1);
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use deskauto_core::elements::{recheck, ElementId, ElementMap, Recheck};
    use deskauto_core::lines::{render, Read, BUDGET_LINES};
    use deskauto_core::platform::*;
    use deskauto_macos::{ax, MacPlatform};
    use std::time::Duration;

    type R<T> = std::result::Result<T, String>;

    fn window(p: &MacPlatform, arg: Option<&String>) -> R<WindowInfo> {
        let ws = p.windows().map_err(|e| e.to_string())?;
        let id = match arg.map(|s| s.as_str()) {
            None | Some("front") => p.last_used_window().ok_or("no window")?,
            Some(n) => WindowId(n.parse().map_err(|_| format!("not a window id: {n}"))?),
        };
        ws.into_iter().find(|w| w.id == id).ok_or_else(|| format!("no window {}", id.0))
    }

    fn read(p: &MacPlatform, map: &mut ElementMap, w: &WindowInfo) -> R<(RawNode, Read)> {
        if let Some(a) = p.apps().map_err(|e| e.to_string())?.into_iter().find(|a| a.proc.pid == w.proc.pid) {
            if deskauto_macos::MANUAL_AX.iter().any(|b| a.bundle.starts_with(b)) {
                let _ = p.set_manual_accessibility(&a.proc);
            }
        }
        let t0 = std::time::Instant::now();
        let (t, cut) = p.tree(w.id, Duration::from_millis(1500)).map_err(|e| e.to_string())?;
        let r = render(map, &t, &w.proc, w.id, None, true, cut, BUDGET_LINES);
        eprintln!("({} ms, {} ids{})", t0.elapsed().as_millis(), r.ids.len(), if cut { ", partial" } else { "" });
        Ok((t, r))
    }

    fn find(r: &Read, needle: &str) -> R<ElementId> {
        r.lines.iter().find(|(id, s)| id.is_some() && s.contains(needle)).and_then(|l| l.0).ok_or_else(|| format!("no line contains {needle:?}"))
    }

    pub fn run(a: Vec<String>) -> R<()> {
        if !ax::trusted() {
            return Err("grant Accessibility to this terminal in System Settings › Privacy & Security › Accessibility".into());
        }
        let p = MacPlatform::new();
        let mut map = ElementMap::default();
        match a.first().map(|s| s.as_str()) {
            Some("apps") => {
                let ws = p.windows().map_err(|e| e.to_string())?;
                for app in p.apps().map_err(|e| e.to_string())? {
                    println!("{} {} {} (pid {}){}", app.name, app.bundle, app.version, app.proc.pid, if app.front { " front" } else { "" });
                    for w in ws.iter().filter(|w| w.proc.pid == app.proc.pid) {
                        println!("    window {} {:?}", w.id.0, w.title);
                    }
                }
            }
            Some("read") => {
                let w = window(&p, a.get(1).filter(|s| !s.starts_with("--")))?;
                let (t, r) = read(&p, &mut map, &w)?;
                println!("{}", r.text);
                if let Some(i) = a.iter().position(|s| s == "--json") {
                    let out = a.get(i + 1).ok_or("--json needs a file")?;
                    std::fs::write(out, serde_json::to_string_pretty(&t).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
                    eprintln!("wrote {out}");
                }
            }
            Some("act") => {
                let w = window(&p, a.get(1))?;
                let needle = a.get(2).ok_or("act needs the text of a line")?;
                let what = a.get(3).map(|s| s.as_str()).unwrap_or("press");
                let (_, r) = read(&p, &mut map, &w)?;
                let id = find(&r, needle)?;
                let n = match recheck(&p, &map, id) {
                    Recheck::Ok(n) => n,
                    Recheck::Refused { reason } => return Err(reason),
                };
                let res = match what.split_once('=') {
                    Some(("set", v)) => p.set_value(&n.handle, v),
                    _ => p.perform(&n.handle, AxAction::Press),
                };
                res.map_err(|e| e.to_string())?;
                println!("{id} {what}: done");
            }
            Some("recheck") => {
                let w = window(&p, a.get(1))?;
                let needle = a.get(2).ok_or("recheck needs the text of a line")?;
                let (_, r) = read(&p, &mut map, &w)?;
                let id = find(&r, needle)?;
                eprintln!("{id} found. Change the app, then press Enter.");
                let mut s = String::new();
                std::io::stdin().read_line(&mut s).map_err(|e| e.to_string())?;
                match recheck(&p, &map, id) {
                    Recheck::Ok(n) => println!("{id} still ok: {} {:?}", n.role, n.name),
                    Recheck::Refused { reason } => println!("refused: {reason}"),
                }
            }
            Some("menu") => {
                let name = a.get(1).ok_or("menu needs an app name")?;
                let path: Vec<String> = a.get(2).ok_or("menu needs a path")?.split('›').map(|s| s.trim().to_string()).collect();
                let app = p.apps().map_err(|e| e.to_string())?.into_iter().find(|x| &x.name == name).ok_or("no such app")?;
                let bar = p.menu_bar(&app.proc, Duration::from_secs(2)).map_err(|e| e.to_string())?;
                let h = menu_item(&bar, &path).ok_or("no such menu item")?;
                p.perform(&h, AxAction::Press).map_err(|e| e.to_string())?;
                println!("pressed {}", path.join(" › "));
            }
            Some("type") => {
                let w = window(&p, a.get(1))?;
                let (needle, text) = (a.get(2).ok_or("type needs a field")?, a.get(3).ok_or("type needs text")?);
                let (_, r) = read(&p, &mut map, &w)?;
                let id = find(&r, needle)?;
                let Recheck::Ok(n) = recheck(&p, &map, id) else { return Err("re-check failed".into()) };
                let plans = deskauto_core::typing::plan_typing(&n, text);
                if plans.is_empty() {
                    return Err("DeskAuto never types into secure fields".into());
                }
                let mut done = None;
                for plan in plans {
                    use deskauto_core::typing::TypePlan;
                    let ok = match &plan {
                        TypePlan::SetValue => p.set_value(&n.handle, text).is_ok(),
                        TypePlan::InsertSelected => p.set_selected_text(&n.handle, text).is_ok(),
                        TypePlan::Paste => {
                            let g = deskauto_core::clipboard::ClipGuard::new(&p);
                            g.put(&deskauto_core::clipboard::ClipGuard::text(text));
                            let v = deskauto_macos::layout::current().shortcut("cmd+v").map_err(|e| e.to_string())?;
                            let r = p.post(Posted::Key { code: v.0, flags: v.1, window: Some(w.id) }, Some(w.proc)).is_ok();
                            std::thread::sleep(Duration::from_millis(300));
                            r
                        }
                        TypePlan::Keystrokes { chunks } => chunks.iter().all(|c| p.post(Posted::Unicode { text: c.clone() }, Some(w.proc)).is_ok()),
                    };
                    std::thread::sleep(Duration::from_millis(150));
                    let after = p.refresh(&n.handle).map_err(|e| e.to_string())?.ok_or("the field is gone")?;
                    if ok && deskauto_core::typing::verify_typed(&n, &after, text, false).is_ok() {
                        done = Some(plan);
                        break;
                    }
                }
                println!("typed with {:?}", done.ok_or("every way failed")?);
            }
            Some("click") => {
                let w = window(&p, a.get(1))?;
                let needle = a.get(2).ok_or("click needs the text of a line")?;
                let drive = a.iter().any(|x| x == "--drive");
                let (_, r) = read(&p, &mut map, &w)?;
                let id = find(&r, needle)?;
                let Recheck::Ok(n) = recheck(&p, &map, id) else { return Err("re-check failed".into()) };
                let at = n.frame.ok_or("no position")?.center();
                p.post(Posted::Mouse { at, button: 0, clicks: 1, window: Some(w.id) }, (!drive).then_some(w.proc)).map_err(|e| e.to_string())?;
                println!("clicked {id} at {at:?} ({})", if drive { "Drive" } else { "Background" });
            }
            Some("shot") => {
                let w = window(&p, a.get(1))?;
                let out = a.get(2).ok_or("shot needs an output file")?;
                let (t, _) = read(&p, &mut map, &w)?;
                let mut mask = vec![];
                t.walk(&mut |n, _| {
                    if let (true, Some(f)) = (n.secure, n.frame) {
                        mask.push(Rect { x: f.x - w.frame.x, y: f.y - w.frame.y, w: f.w, h: f.h });
                    }
                });
                let s = p.screenshot(ShotTarget::Window(w.id), (1280, 800), &mask).map_err(|e| e.to_string())?;
                std::fs::write(out, &s.png).map_err(|e| e.to_string())?;
                println!("{}×{} → {out} ({} password fields masked)", s.w, s.h, mask.len());
            }
            Some("tap") => {
                let h = deskauto_macos::tap::start(|e| println!("{e:?}")).ok_or("macOS refused the input tap (Input Monitoring / Accessibility)")?;
                std::thread::sleep(Duration::from_secs(10));
                h.stop();
            }
            _ => return Err("usage: deskauto-ax apps | read | act | recheck | menu | type | click | shot | tap (see the source header)".into()),
        }
        Ok(())
    }

    /// Follow a menu path by titles, through the AXMenu levels in between.
    fn menu_item(bar: &RawNode, path: &[String]) -> Option<Handle> {
        let mut level = vec![bar];
        let mut found = None;
        for want in path {
            let mut next = None;
            for n in &level {
                n.walk(&mut |x, _| {
                    if next.is_none() && matches!(x.role.as_str(), "AXMenuBarItem" | "AXMenuItem") && x.name.trim() == want.trim() {
                        next = Some(x);
                    }
                });
            }
            let hit = next?;
            found = Some(hit.handle);
            level = vec![hit];
        }
        found
    }
}
