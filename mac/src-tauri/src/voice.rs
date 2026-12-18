//! Voice in (spec 11): hold the talk shortcut to record a clip (AVAudioRecorder, 16 kHz mono); on release it becomes
//! text, on this Mac (Apple's recognizer, on-device only, with the open apps and on-screen names as hints) or online
//! (Deepgram, OpenAI) through Rust with the key from the Keychain. Spoken replies are off unless asked for.

use crate::state::AppState;
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::AnyThread;
use objc2_avf_audio::AVAudioRecorder;
use objc2_foundation::{NSDictionary, NSError, NSNumber, NSString, NSURL};
use objc2_speech::{SFSpeechRecognitionResult, SFSpeechRecognizer, SFSpeechURLRecognitionRequest};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

struct Recorder(Retained<AVAudioRecorder>);
unsafe impl Send for Recorder {}

static RECORDING: Mutex<Option<(Recorder, PathBuf, std::time::Instant)>> = Mutex::new(None);

#[derive(Serialize)]
pub struct Transcript {
    pub text: String,
    pub provider: String,
    pub ms: u64,
}

fn settings() -> Retained<NSDictionary<NSString, AnyObject>> {
    let k = |s: &str| NSString::from_str(s);
    let keys = [k("AVFormatID"), k("AVSampleRateKey"), k("AVNumberOfChannelsKey"), k("AVLinearPCMBitDepthKey"), k("AVLinearPCMIsFloatKey")];
    let vals: [Retained<NSNumber>; 5] = [NSNumber::new_u32(0x6c70636d /* 'lpcm' */), NSNumber::new_f64(16_000.0), NSNumber::new_u32(1), NSNumber::new_u32(16), NSNumber::new_bool(false)];
    let key_refs: Vec<&NSString> = keys.iter().map(|x| &**x).collect();
    let val_refs: Vec<&AnyObject> = vals.iter().map(|x| -> &AnyObject { x }).collect();
    NSDictionary::from_slices(&key_refs, &val_refs)
}

#[tauri::command]
pub fn voice_start(app: AppHandle) -> Result<(), String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join("talk.wav");
    let url = NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()));
    let rec = unsafe { AVAudioRecorder::initWithURL_settings_error(AVAudioRecorder::alloc(), &url, &settings()) }.map_err(|e| e.localizedDescription().to_string())?;
    if !unsafe { rec.record() } {
        return Err("DeskAuto could not use the microphone: allow it in System Settings › Privacy & Security › Microphone.".into());
    }
    *RECORDING.lock().unwrap() = Some((Recorder(rec), file, std::time::Instant::now()));
    crate::sounds::play(&app, "listen");
    Ok(())
}

fn on_device(file: &std::path::Path, hints: Vec<String>) -> Result<String, String> {
    let rec = unsafe { SFSpeechRecognizer::new() };
    if !unsafe { rec.supportsOnDeviceRecognition() } {
        return Err("On-device recognition is not available for this language: choose an online provider in Settings › Voice.".into());
    }
    let url = NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()));
    let req = unsafe { SFSpeechURLRecognitionRequest::initWithURL(SFSpeechURLRecognitionRequest::alloc(), &url) };
    unsafe {
        req.setRequiresOnDeviceRecognition(true);
        let strs: Vec<Retained<NSString>> = hints.iter().map(|h| NSString::from_str(h)).collect();
        req.setContextualStrings(&objc2_foundation::NSArray::from_retained_slice(&strs));
    }
    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    let tx = Mutex::new(Some(tx));
    let block = RcBlock::new(move |result: *mut SFSpeechRecognitionResult, error: *mut NSError| {
        let send = |v| {
            if let Some(t) = tx.lock().unwrap().take() {
                let _ = t.send(v);
            }
        };
        if let Some(e) = unsafe { error.as_ref() } {
            send(Err(e.localizedDescription().to_string()));
        } else if let Some(r) = unsafe { result.as_ref() } {
            if unsafe { r.isFinal() } {
                send(Ok(unsafe { r.bestTranscription().formattedString() }.to_string()));
            }
        }
    });
    let _task = unsafe { rec.recognitionTaskWithRequest_resultHandler(&req, &block) };
    rx.recv_timeout(std::time::Duration::from_secs(20)).map_err(|_| "Recognition took too long.".to_string())?
}

async fn online(state: &AppState, provider: &str, file: &std::path::Path) -> Result<String, String> {
    let wav = std::fs::read(file).map_err(|e| e.to_string())?;
    let key = crate::keys::key_get(provider).ok_or(format!("No key for {provider}: add it in Settings › Voice."))?;
    match provider {
        "deepgram" => {
            let r: serde_json::Value = state.http.post("https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true").header("Authorization", format!("Token {key}")).header("Content-Type", "audio/wav").body(wav).send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
            Ok(r["results"]["channels"][0]["alternatives"][0]["transcript"].as_str().unwrap_or_default().to_string())
        }
        "openai" => {
            let part = reqwest::multipart::Part::bytes(wav).file_name("talk.wav").mime_str("audio/wav").map_err(|e| e.to_string())?;
            let form = reqwest::multipart::Form::new().text("model", "gpt-4o-transcribe").part("file", part);
            let r: serde_json::Value = state.http.post("https://api.openai.com/v1/audio/transcriptions").bearer_auth(key).multipart(form).send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
            Ok(r["text"].as_str().unwrap_or_default().to_string())
        }
        other => Err(format!("Unknown voice provider {other}.")),
    }
}

#[tauri::command]
pub async fn voice_stop(app: AppHandle, state: State<'_, AppState>) -> Result<Transcript, String> {
    let (rec, file, t0) = RECORDING.lock().unwrap().take().ok_or("Not listening.")?;
    unsafe { rec.0.stop() };
    drop(rec);
    if t0.elapsed() < std::time::Duration::from_millis(250) {
        return Err("Hold the shortcut while you speak.".into());
    }
    let provider: String = state.store.setting("voice_provider").ok().flatten().unwrap_or_else(|| "mac".into());
    let started = std::time::Instant::now();
    let text = if provider == "mac" {
        let apps: Vec<String> = deskauto_core::platform::Platform::apps(state.platform.as_ref()).unwrap_or_default().into_iter().map(|a| a.name).collect();
        let hints = deskauto_core::voice::hints(&apps, &[]);
        tauri::async_runtime::spawn_blocking(move || on_device(&file, hints)).await.map_err(|e| e.to_string())??
    } else {
        online(&state, &provider, &file).await?
    };
    let _ = app.emit("transcript", &text);
    Ok(Transcript { text, provider, ms: started.elapsed().as_millis() as u64 })
}
