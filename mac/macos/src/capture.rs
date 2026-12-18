//! Screenshots, on request only (spec 6.1, 9.3): macOS's own `screencapture` (ScreenCaptureKit underneath, under
//! DeskAuto's Screen Recording permission), then CoreGraphics scales the picture to fit 1280×800 and blacks out
//! password fields. Our own windows are never captured (they are created with sharingType = none). No screenshots
//! while Secure Input is on.

use crate::ffi::*;
use core_foundation::base::TCFType;
use core_foundation::data::CFData;
use core_foundation::string::CFString;
use core_foundation_sys::base::CFRelease;
use core_foundation_sys::data::{CFDataCreateMutable, CFDataGetBytePtr, CFDataGetLength};
use deskauto_core::platform::{PlatformError, Rect, Result, Shot, ShotTarget};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::process::Command;

fn grab(target: ShotTarget, frame: Option<Rect>) -> Result<Vec<u8>> {
    let dir = std::env::temp_dir().join(format!("deskauto-shot-{}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| PlatformError::Other(e.to_string()))?;
    let file = dir.join("shot.png");
    let mut c = Command::new("/usr/sbin/screencapture");
    c.args(["-x", "-t", "png", "-o"]);
    match target {
        ShotTarget::Window(w) => {
            c.arg(format!("-l{}", w.0));
        }
        ShotTarget::Display(d) => {
            c.arg(format!("-D{}", d + 1));
        }
        ShotTarget::Region(_, r) => {
            let f = frame.unwrap_or_default();
            c.arg(format!("-R{},{},{},{}", f.x + r.x, f.y + r.y, r.w, r.h));
        }
    }
    let out = c.arg(&file).output().map_err(|e| PlatformError::Other(e.to_string()))?;
    let png = std::fs::read(&file).map_err(|_| {
        let err = String::from_utf8_lossy(&out.stderr).to_string();
        PlatformError::Denied(if err.trim().is_empty() { "DeskAuto needs the Screen Recording permission".into() } else { err })
    })?;
    let _ = std::fs::remove_file(&file);
    if png.len() < 100 {
        return Err(PlatformError::Denied("DeskAuto needs the Screen Recording permission".into()));
    }
    Ok(png)
}

/// Decode a PNG, scale it to fit `max`, fill `mask` rects (in the picture's original points, origin top-left) black,
/// and encode it again. Returns (png, width, height).
pub fn scale_and_mask(png: &[u8], max: (u32, u32), mask: &[Rect], points: (f64, f64)) -> Result<(Vec<u8>, u32, u32)> {
    unsafe {
        let data = CFData::from_buffer(png);
        let src = CGImageSourceCreateWithData(data.as_concrete_TypeRef(), std::ptr::null());
        if src.is_null() {
            return Err(PlatformError::Other("could not read the screenshot".into()));
        }
        let img = CGImageSourceCreateImageAtIndex(src, 0, std::ptr::null());
        CFRelease(src as _);
        if img.is_null() {
            return Err(PlatformError::Other("could not read the screenshot".into()));
        }
        let (w0, h0) = (CGImageGetWidth(img) as f64, CGImageGetHeight(img) as f64);
        let k = (max.0 as f64 / w0).min(max.1 as f64 / h0).min(1.0);
        let (w, h) = ((w0 * k).round().max(1.0) as usize, (h0 * k).round().max(1.0) as usize);
        let space = CGColorSpaceCreateDeviceRGB();
        let ctx = CGBitmapContextCreate(std::ptr::null_mut(), w, h, 8, 0, space, kCGImageAlphaPremultipliedLast);
        CGColorSpaceRelease(space);
        CGContextDrawImage(ctx, CGRect { origin: CGPoint { x: 0.0, y: 0.0 }, size: CGSize { width: w as f64, height: h as f64 } }, img);
        CGImageRelease(img);
        // mask rects arrive in points from the window's top-left; the context's origin is bottom-left, in pixels
        let (sx, sy) = (w as f64 / points.0.max(1.0), h as f64 / points.1.max(1.0));
        CGContextSetRGBFillColor(ctx, 0.0, 0.0, 0.0, 1.0);
        for r in mask {
            let rr = CGRect { origin: CGPoint { x: r.x * sx, y: h as f64 - (r.y + r.h) * sy }, size: CGSize { width: r.w * sx, height: r.h * sy } };
            CGContextFillRect(ctx, rr);
        }
        let out = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
        let buf = CFDataCreateMutable(std::ptr::null(), 0);
        let dest = CGImageDestinationCreateWithData(buf, CFString::new("public.png").as_concrete_TypeRef(), 1, std::ptr::null());
        CGImageDestinationAddImage(dest, out, std::ptr::null());
        let ok = CGImageDestinationFinalize(dest);
        CFRelease(dest as _);
        CGImageRelease(out);
        let bytes = std::slice::from_raw_parts(CFDataGetBytePtr(buf), CFDataGetLength(buf) as usize).to_vec();
        CFRelease(buf as _);
        if !ok {
            return Err(PlatformError::Other("could not encode the screenshot".into()));
        }
        Ok((bytes, w as u32, h as u32))
    }
}

pub fn screenshot(target: ShotTarget, frame: Option<Rect>, max: (u32, u32), mask: &[Rect]) -> Result<Shot> {
    if unsafe { IsSecureEventInputEnabled() } != 0 {
        return Err(PlatformError::Denied("Secure Input is on (a password field has focus somewhere): no screenshots until it is off".into()));
    }
    let raw = grab(target, frame)?;
    let points = match (target, frame) {
        (ShotTarget::Region(_, r), _) => (r.w, r.h),
        (_, Some(f)) => (f.w, f.h),
        _ => (1.0, 1.0),
    };
    let mask: Vec<Rect> = if matches!(target, ShotTarget::Display(_)) { vec![] } else { mask.to_vec() };
    let (png, w, h) = scale_and_mask(&raw, max, &mask, points)?;
    let mut hs = DefaultHasher::new();
    png.hash(&mut hs);
    Ok(Shot { png, w, h, window_frame: frame, hash: hs.finish() })
}
