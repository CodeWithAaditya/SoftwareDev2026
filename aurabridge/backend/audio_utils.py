"""
Core DSP utilities: STFT, MFCC, F0, formants, spectral features, directionality.
All heavy computation lives here — track_a.py and track_b.py call these.
"""

import numpy as np
from typing import Optional
import warnings
warnings.filterwarnings('ignore')

try:
    import librosa
    LIBROSA_OK = True
except ImportError:
    LIBROSA_OK = False

try:
    import parselmouth
    from parselmouth.praat import call
    PARSELMOUTH_OK = True
except ImportError:
    PARSELMOUTH_OK = False


# ---------------------------------------------------------------------------
# STFT / Spectrogram
# ---------------------------------------------------------------------------

def compute_stft(audio: np.ndarray, sr: int, n_fft: int = 512, hop_length: int = 160) -> np.ndarray:
    """Returns magnitude spectrogram (n_fft//2+1, frames)."""
    if LIBROSA_OK:
        return np.abs(librosa.stft(audio, n_fft=n_fft, hop_length=hop_length, window='hann'))
    # Manual fallback
    frame_len = n_fft
    frames = librosa_frames_manual(audio, frame_len, hop_length)
    window = np.hanning(frame_len)
    specs = [np.abs(np.fft.rfft(f * window, n=n_fft)) for f in frames]
    return np.array(specs).T if specs else np.zeros((n_fft // 2 + 1, 1))


def librosa_frames_manual(audio: np.ndarray, frame_len: int, hop: int):
    n = len(audio)
    frames = []
    for start in range(0, n - frame_len + 1, hop):
        frames.append(audio[start:start + frame_len])
    return frames


def compute_mel_spectrogram(audio: np.ndarray, sr: int, n_mels: int = 128) -> np.ndarray:
    """Returns log-mel spectrogram (n_mels, frames) suitable for YAMNet input."""
    if not LIBROSA_OK:
        return np.zeros((n_mels, 10))
    mel = librosa.feature.melspectrogram(y=audio, sr=sr, n_mels=n_mels, n_fft=512, hop_length=160)
    return librosa.power_to_db(mel, ref=np.max)


# ---------------------------------------------------------------------------
# MFCC (39-dim per frame)
# ---------------------------------------------------------------------------

def compute_mfcc(audio: np.ndarray, sr: int, n_mfcc: int = 13) -> np.ndarray:
    """Returns (39, frames): 13 MFCCs + 13 delta + 13 delta-delta."""
    if not LIBROSA_OK:
        return np.zeros((39, 10))
    mfcc = librosa.feature.mfcc(y=audio, sr=sr, n_mfcc=n_mfcc, n_fft=400, hop_length=160)
    delta = librosa.feature.delta(mfcc)
    delta2 = librosa.feature.delta(mfcc, order=2)
    return np.vstack([mfcc, delta, delta2])  # (39, T)


# ---------------------------------------------------------------------------
# F0 / Pitch
# ---------------------------------------------------------------------------

def compute_f0(audio: np.ndarray, sr: int) -> dict:
    """Returns dict with mean/std/min/max/range/slope of F0 (voiced frames only)."""
    empty = dict(mean_f0=0.0, std_f0=0.0, min_f0=0.0, max_f0=0.0, range_f0=0.0, slope_f0=0.0)
    if not LIBROSA_OK:
        return empty
    try:
        f0, voiced_flag, _ = librosa.pyin(
            audio, fmin=librosa.note_to_hz('C2'), fmax=librosa.note_to_hz('C7'),
            sr=sr, hop_length=160
        )
        voiced = f0[voiced_flag] if voiced_flag is not None else f0[~np.isnan(f0)]
        voiced = voiced[~np.isnan(voiced)]
        if len(voiced) < 4:
            return empty
        x = np.arange(len(voiced), dtype=float)
        slope = float(np.polyfit(x, voiced, 1)[0]) if len(voiced) > 1 else 0.0
        return dict(
            mean_f0=float(np.mean(voiced)),
            std_f0=float(np.std(voiced)),
            min_f0=float(np.min(voiced)),
            max_f0=float(np.max(voiced)),
            range_f0=float(np.max(voiced) - np.min(voiced)),
            slope_f0=slope,
        )
    except Exception:
        return empty


# ---------------------------------------------------------------------------
# Formants via LPC (parselmouth)
# ---------------------------------------------------------------------------

def compute_formants(audio: np.ndarray, sr: int) -> dict:
    empty = dict(f1_mean=0.0, f1_std=0.0, f2_mean=0.0, f2_std=0.0, f3_mean=0.0, f3_std=0.0)
    if not PARSELMOUTH_OK:
        return empty
    try:
        snd = parselmouth.Sound(audio, sampling_frequency=sr)
        formant = call(snd, "To Formant (burg)", 0.0, 5, 5500, 0.025, 50)
        n_frames = call(formant, "Get number of frames")
        if n_frames < 3:
            return empty
        f1, f2, f3 = [], [], []
        for i in range(1, n_frames + 1):
            t = call(formant, "Get time from frame number", i)
            v1 = call(formant, "Get value at time", 1, t, "Hertz", "Linear")
            v2 = call(formant, "Get value at time", 2, t, "Hertz", "Linear")
            v3 = call(formant, "Get value at time", 3, t, "Hertz", "Linear")
            if not (np.isnan(v1) or v1 == 0): f1.append(v1)
            if not (np.isnan(v2) or v2 == 0): f2.append(v2)
            if not (np.isnan(v3) or v3 == 0): f3.append(v3)
        def safe_stats(arr):
            if not arr: return 0.0, 0.0
            return float(np.mean(arr)), float(np.std(arr))
        f1m, f1s = safe_stats(f1)
        f2m, f2s = safe_stats(f2)
        f3m, f3s = safe_stats(f3)
        return dict(f1_mean=f1m, f1_std=f1s, f2_mean=f2m, f2_std=f2s, f3_mean=f3m, f3_std=f3s)
    except Exception:
        return empty


# ---------------------------------------------------------------------------
# Jitter & Shimmer (parselmouth)
# ---------------------------------------------------------------------------

def compute_jitter_shimmer(audio: np.ndarray, sr: int) -> dict:
    empty = dict(jitter_local=0.0, jitter_rap=0.0, shimmer_local=0.0, shimmer_apq=0.0)
    if not PARSELMOUTH_OK:
        return empty
    try:
        snd = parselmouth.Sound(audio, sampling_frequency=sr)
        duration = call(snd, "Get total duration")
        if duration < 0.1:
            return empty
        pp = call(snd, "To PointProcess (periodic, cc)", 75, 500)
        jitter_local = call(pp, "Get jitter (local)", 0, 0, 0.0001, 0.02, 1.3)
        jitter_rap = call(pp, "Get jitter (rap)", 0, 0, 0.0001, 0.02, 1.3)
        shimmer_local = call([snd, pp], "Get shimmer (local)", 0, 0, 0.0001, 0.02, 1.3, 1.6)
        shimmer_apq = call([snd, pp], "Get shimmer (apq3)", 0, 0, 0.0001, 0.02, 1.3, 1.6)
        def safe(v): return 0.0 if (v is None or np.isnan(v)) else float(v)
        return dict(
            jitter_local=safe(jitter_local),
            jitter_rap=safe(jitter_rap),
            shimmer_local=safe(shimmer_local),
            shimmer_apq=safe(shimmer_apq),
        )
    except Exception:
        return empty


# ---------------------------------------------------------------------------
# Spectral statistics
# ---------------------------------------------------------------------------

def compute_spectral_features(audio: np.ndarray, sr: int) -> dict:
    empty = dict(centroid=0.0, flux=0.0, rolloff=0.0, flatness=0.0, zcr=0.0, rms=0.0)
    if not LIBROSA_OK:
        return empty
    try:
        centroid = float(np.mean(librosa.feature.spectral_centroid(y=audio, sr=sr)))
        rolloff = float(np.mean(librosa.feature.spectral_rolloff(y=audio, sr=sr)))
        flatness = float(np.mean(librosa.feature.spectral_flatness(y=audio)))
        zcr = float(np.mean(librosa.feature.zero_crossing_rate(audio)))
        rms = float(np.mean(librosa.feature.rms(y=audio)))
        # Spectral flux: mean frame-to-frame difference
        spec = np.abs(librosa.stft(audio, n_fft=512, hop_length=160))
        flux = float(np.mean(np.sum(np.diff(spec, axis=1) ** 2, axis=0)))
        return dict(centroid=centroid, flux=flux, rolloff=rolloff, flatness=flatness, zcr=zcr, rms=rms)
    except Exception:
        return empty


# ---------------------------------------------------------------------------
# Full 66-dim feature vector
# ---------------------------------------------------------------------------

def build_feature_vector(audio: np.ndarray, sr: int) -> np.ndarray:
    """Concatenates all acoustic features into a ~66-dim vector (per utterance)."""
    mfcc = compute_mfcc(audio, sr)           # (39, T) → mean over time → 39
    mfcc_mean = np.mean(mfcc, axis=1)

    f0 = compute_f0(audio, sr)               # 6 values
    formants = compute_formants(audio, sr)   # 6 values
    spectral = compute_spectral_features(audio, sr)  # 6 values
    jitter = compute_jitter_shimmer(audio, sr)       # 4 values

    rms = spectral.get('rms', 0.0)
    speaking_rate = estimate_speaking_rate(audio, sr)  # 2 values

    f0_vec = [f0['mean_f0'], f0['std_f0'], f0['min_f0'], f0['max_f0'], f0['range_f0'], f0['slope_f0']]
    form_vec = [formants['f1_mean'], formants['f1_std'], formants['f2_mean'],
                formants['f2_std'], formants['f3_mean'], formants['f3_std']]
    spec_vec = [spectral['centroid'], spectral['flux'], spectral['rolloff'],
                spectral['flatness'], spectral['zcr'], spectral['rms']]
    jit_vec = [jitter['jitter_local'], jitter['jitter_rap'],
               jitter['shimmer_local'], jitter['shimmer_apq']]
    rms_vec = [rms, float(np.std(librosa.feature.rms(y=audio)) if LIBROSA_OK else 0),
               float(np.max(librosa.feature.rms(y=audio)) if LIBROSA_OK else 0)]
    rate_vec = list(speaking_rate.values())

    full = np.concatenate([mfcc_mean, f0_vec, form_vec, spec_vec, jit_vec, rms_vec, rate_vec])
    return full.astype(np.float32)


def estimate_speaking_rate(audio: np.ndarray, sr: int) -> dict:
    """Estimate syllable rate and mean pause duration from envelope."""
    if not LIBROSA_OK:
        return dict(syllable_rate=0.0, mean_pause=0.0)
    try:
        rms = librosa.feature.rms(y=audio, hop_length=160)[0]
        threshold = np.mean(rms) * 0.5
        voiced = rms > threshold
        transitions = np.diff(voiced.astype(int))
        onsets = np.sum(transitions == 1)
        duration = len(audio) / sr
        syllable_rate = onsets / max(duration, 0.1)
        pause_frames = np.sum(~voiced)
        mean_pause = (pause_frames * 160 / sr) / max(np.sum(transitions == -1), 1)
        return dict(syllable_rate=float(syllable_rate), mean_pause=float(mean_pause))
    except Exception:
        return dict(syllable_rate=0.0, mean_pause=0.0)


# ---------------------------------------------------------------------------
# Sound directionality (dual-mic ITD/ILD)
# ---------------------------------------------------------------------------

def estimate_direction(audio: np.ndarray, sr: int) -> dict:
    """
    For stereo input (2, N): compute ITD and ILD to estimate direction.
    For mono (N,): return uniform (no direction info).
    Returns {direction_deg, confidence}.
    """
    if audio.ndim == 1 or audio.shape[0] == 1:
        return dict(direction_deg=-1, confidence=0.0)

    ch1 = audio[0].astype(np.float32)
    ch2 = audio[1].astype(np.float32)

    # ILD: level difference in dB
    rms1 = np.sqrt(np.mean(ch1 ** 2)) + 1e-10
    rms2 = np.sqrt(np.mean(ch2 ** 2)) + 1e-10
    ild_db = 20 * np.log10(rms1 / rms2)  # positive = louder on ch1 (top mic)

    # ITD: cross-correlation peak lag
    max_lag = int(sr * 0.001)  # 1ms max lag
    corr = np.correlate(ch1, ch2, mode='full')
    mid = len(corr) // 2
    search = corr[mid - max_lag: mid + max_lag + 1]
    lag_samples = np.argmax(np.abs(search)) - max_lag
    itd_ms = lag_samples / sr * 1000  # milliseconds

    # Map to angle: positive lag → sound from ch1 side (~270 degrees = left)
    # Simple linear mapping: -1ms → 270 deg (left), +1ms → 90 deg (right)
    angle = 180 + np.clip(itd_ms * 90, -90, 90)  # 90=right, 270=left
    confidence = min(1.0, abs(ild_db) / 6 + abs(itd_ms) * 0.5)

    return dict(direction_deg=float(angle % 360), confidence=float(np.clip(confidence, 0, 1)))


# ---------------------------------------------------------------------------
# Utility
# ---------------------------------------------------------------------------

def decode_audio_bytes(raw: bytes, sr_out: int = 22050) -> tuple[np.ndarray, float]:
    """
    Decode audio bytes to (mono_float32_array, direction_deg).
    Handles WAV, FLAC, and other soundfile-supported formats.
    For stereo input, direction is estimated from the two channels before mixing.
    Falls back to raw int16 PCM if soundfile fails. direction_deg is -1 for mono.
    """
    import io
    try:
        import soundfile as sf
        buf = io.BytesIO(raw)
        audio, sr_in = sf.read(buf, dtype='float32', always_2d=False)
        direction_deg = -1.0
        if audio.ndim > 1 and audio.shape[1] >= 2:
            # Compute direction from stereo channels before mixing to mono.
            # estimate_direction expects shape (2, N).
            stereo = audio[:, :2].T
            dir_result = estimate_direction(stereo, sr_in)
            direction_deg = float(dir_result.get('direction_deg', -1))
            audio = audio.mean(axis=1)
        if sr_in != sr_out:
            audio = resample(audio, sr_in, sr_out)
        return audio.astype(np.float32), direction_deg
    except Exception:
        pass
    # Last resort: raw int16 PCM at assumed sr_out
    try:
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        return audio, -1.0
    except Exception:
        return np.zeros(sr_out, dtype=np.float32), -1.0


def resample(audio: np.ndarray, sr_in: int, sr_out: int) -> np.ndarray:
    if sr_in == sr_out:
        return audio
    if LIBROSA_OK:
        return librosa.resample(audio, orig_sr=sr_in, target_sr=sr_out)
    # Naive linear resample fallback
    ratio = sr_out / sr_in
    n_out = int(len(audio) * ratio)
    return np.interp(np.linspace(0, len(audio) - 1, n_out), np.arange(len(audio)), audio)
