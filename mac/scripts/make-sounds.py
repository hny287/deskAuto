#!/usr/bin/env python3
"""DeskAuto's own sounds (spec 4.7), synthesised so they are original and tiny: 22.05 kHz mono 16-bit WAV.
Run: python3 mac/scripts/make-sounds.py  (writes mac/src-tauri/sounds/*.wav)"""
import math, struct, wave, pathlib

RATE = 22050
OUT = pathlib.Path(__file__).resolve().parent.parent / "src-tauri" / "sounds"

def tone(notes, gain=0.32):
    """notes: (start s, length s, Hz start, Hz end); soft attack, exponential decay, a little second harmonic."""
    end = max(s + l for s, l, _, _ in notes) + 0.02
    buf = [0.0] * int(end * RATE)
    for s, l, f0, f1 in notes:
        n = int(l * RATE)
        phase = 0.0
        for i in range(n):
            t = i / RATE
            f = f0 + (f1 - f0) * (i / n)
            phase += 2 * math.pi * f / RATE
            env = min(1.0, t / 0.008) * math.exp(-t * 7.0 / l)
            buf[int(s * RATE) + i] += gain * env * (math.sin(phase) + 0.18 * math.sin(2 * phase))
    peak = max(1e-9, max(abs(x) for x in buf))
    k = min(1.0, 0.9 / peak)
    return [x * k for x in buf]

SOUNDS = {
    "listen":    [(0, 0.09, 660, 880)],                       # a soft rising tick
    "step":      [(0, 0.05, 1240, 1180)],                     # a quiet tap
    "countdown": [(0, 0.08, 980, 980)],                       # a beep per second
    "done":      [(0, 0.12, 784, 784), (0.10, 0.22, 1047, 1047)],  # a two-note chime
    "needs":     [(0, 0.08, 330, 300), (0.14, 0.10, 330, 300)],    # a low double knock
    "error":     [(0, 0.22, 262, 220)],                       # a low tone
}

OUT.mkdir(parents=True, exist_ok=True)
for name, notes in SOUNDS.items():
    samples = tone(notes, 0.18 if name == "step" else 0.32)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, x)) * 32767)) for x in samples))
    print(name, (OUT / f"{name}.wav").stat().st_size, "bytes")
