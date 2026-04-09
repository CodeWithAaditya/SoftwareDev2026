"""
Track A: Ambient sound classification using STFT spectral analysis.

Pipeline:
  1. STFT → spectrogram (always runs, even for quiet audio)
  2. Extract frequency-band energies, spectral shape, temporal features
  3. Rule-based classification from spectral fingerprints
  4. AST model (when loaded) overrides for its matched labels

Why FFT / STFT?
  - Energy alone cannot distinguish a doorbell from a car horn or a knock.
  - The frequency content, tonal vs noise character, how that content sweeps
    over time (siren), and the temporal burst pattern (knock, bark) together
    form reliable fingerprints for each sound class.
"""

import numpy as np
import logging
from audio_utils import estimate_direction, resample

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# True silence threshold — below this, skip all inference
SILENCE_RMS = 0.0006

# AST label substrings that indicate human speech.
# When speech is detected we suppress social FFT classifiers (dog, knock, baby,
# etc.) because human speech shares too many spectral features with them.
# Safety-critical sounds (fire alarm, siren, car horn) are never suppressed.
SPEECH_KEYWORDS = frozenset({
    'speech', 'conversation', 'narration', 'monologue',
    'male speech', 'female speech', 'child speech', 'shout', 'yell',
})

# AST label → our display mapping (substring match on model output, case-insensitive)
LABEL_MAP = [
    ('fire alarm',     dict(sound_class='fire_alarm',     label='Fire alarm',     icon='🔥', urgency='critical')),
    ('smoke detector', dict(sound_class='smoke_detector', label='Smoke detector', icon='🚨', urgency='critical')),
    ('smoke alarm',    dict(sound_class='smoke_detector', label='Smoke detector', icon='🚨', urgency='critical')),
    ('siren',          dict(sound_class='siren',          label='Siren',          icon='🚑', urgency='critical')),
    ('car alarm',      dict(sound_class='car_alarm',      label='Car alarm',      icon='🚨', urgency='critical')),
    ('car horn',       dict(sound_class='car_horn',       label='Car horn',       icon='📢', urgency='critical')),
    ('glass',          dict(sound_class='glass_breaking', label='Glass breaking', icon='💥', urgency='critical')),
    ('doorbell',       dict(sound_class='doorbell',       label='Doorbell',       icon='🔔', urgency='social')),
    ('knock',          dict(sound_class='knock',          label='Knock',          icon='🚪', urgency='social')),
    ('crying',         dict(sound_class='baby_crying',    label='Baby crying',    icon='👶', urgency='social')),
    ('baby',           dict(sound_class='baby_crying',    label='Baby crying',    icon='👶', urgency='social')),
    ('dog',            dict(sound_class='dog_barking',    label='Dog barking',    icon='🐕', urgency='social')),
    ('telephone',      dict(sound_class='telephone',      label='Telephone',      icon='📱', urgency='social')),
    ('ringtone',       dict(sound_class='telephone',      label='Telephone',      icon='📱', urgency='social')),
    ('applause',       dict(sound_class='applause',       label='Applause',       icon='👏', urgency='social')),
    ('microwave',      dict(sound_class='microwave',      label='Microwave',      icon='⏱️', urgency='contextual')),
    ('music',          dict(sound_class='music',          label='Music',          icon='🎵', urgency='contextual')),
]


# ---------------------------------------------------------------------------
# TrackA
# ---------------------------------------------------------------------------

class TrackA:
    def __init__(self):
        self.pipe = None
        self.ast_ok = False
        self._load_model()

    def _load_model(self):
        try:
            from transformers import pipeline
            self.pipe = pipeline(
                'audio-classification',
                model='MIT/ast-finetuned-audioset-10-10-0.4593',
                top_k=10,
            )
            self.ast_ok = True
            logger.info('AST audio classifier loaded')
        except Exception as e:
            logger.warning(f'AST model not available ({e}), FFT classifier only')

    # ------------------------------------------------------------------
    # Public entry point
    # ------------------------------------------------------------------

    def classify(self, audio: np.ndarray, sr: int) -> dict:
        if len(audio) < sr * 0.1:
            return self._empty_result()

        audio_16k = resample(audio, sr, 16000)
        direction = estimate_direction(audio, sr)
        rms = float(np.sqrt(np.mean(audio_16k ** 2)))

        if rms < SILENCE_RMS:
            result = self._empty_result()
        else:
            # AST runs first (when available) — it gives us both a specific label
            # match AND a speech-presence signal used to gate the FFT classifier.
            ast_match = None
            speech_active = False
            if self.ast_ok and rms > 0.005:
                ast_match, speech_active = self._ast_classify(audio_16k)

            if ast_match is not None:
                result = ast_match
            else:
                # FFT classifier: pass speech_active so social rules can be
                # suppressed when the user is speaking.
                result = self._fft_classify(audio_16k, 16000, rms, speech_active)

        # Only take direction_deg — do NOT use .update() because direction also
        # carries a 'confidence' key that would overwrite the sound confidence.
        result['direction_deg'] = direction.get('direction_deg', -1)
        result['energy'] = rms

        sc = result.get('sound_class', 'silence')
        if sc != 'silence':
            logger.info(
                f"Track A: {sc} | label={result.get('label')} "
                f"conf={result.get('confidence', 0):.2f} rms={rms:.4f}"
            )
        else:
            logger.debug(f"Track A: silence rms={rms:.4f}")

        return result

    # ------------------------------------------------------------------
    # STFT feature extraction
    # ------------------------------------------------------------------

    def _extract_features(self, audio: np.ndarray, sr: int) -> dict:
        """
        Compute a spectrogram via overlapping FFT windows and derive:
          - Normalised band energies (6 bands)
          - Spectral centroid, flatness, peak frequency, tonal ratio, rolloff
          - Temporal onset strength, periodicity, frequency sweep
        """
        n_fft = 2048
        hop   = 512
        window = np.hanning(n_fft)
        freqs  = np.fft.rfftfreq(n_fft, 1.0 / sr)   # (1025,) at 16 kHz

        # Build spectrogram frame-by-frame
        frames = [
            np.abs(np.fft.rfft(audio[i:i + n_fft] * window))
            for i in range(0, len(audio) - n_fft + 1, hop)
        ]
        if not frames:
            pad = np.zeros(n_fft)
            pad[:len(audio)] = audio
            frames = [np.abs(np.fft.rfft(pad * window))]

        spec      = np.array(frames)           # (T, F)
        mean_spec = np.mean(spec, axis=0)      # average spectrum
        total     = np.sum(mean_spec) + 1e-9

        # ── Band energies (normalised to sum-to-≈1) ──────────────────────
        def band(lo, hi):
            m = (freqs >= lo) & (freqs < hi)
            return float(np.sum(mean_spec[m]) / total) if m.any() else 0.0

        b_sub  = band(20,   80)    # sub-bass
        b_bass = band(80,   250)   # bass
        b_lo   = band(250,  500)   # low-mid
        b_mid  = band(500,  2000)  # mid
        b_hi   = band(2000, 4000)  # high-mid  (alarms live here)
        b_air  = band(4000, 8000)  # high/air

        # ── Spectral shape ───────────────────────────────────────────────
        centroid = float(np.dot(freqs, mean_spec) / total)

        # Flatness: 0 = pure tone, 1 = white noise
        log_mean = float(np.exp(np.mean(np.log(mean_spec + 1e-9))))
        flatness = float(np.clip(log_mean / (np.mean(mean_spec) + 1e-9), 0.0, 1.0))

        # Peak frequency and prominence over neighbouring bins
        peak_idx   = int(np.argmax(mean_spec))
        peak_freq  = float(freqs[peak_idx])
        sorted_s   = np.sort(mean_spec)[::-1]
        tonal_ratio = float(sorted_s[0] / (np.mean(sorted_s[1:10]) + 1e-9))

        # 85-percentile rolloff frequency
        cumsum    = np.cumsum(mean_spec)
        ri        = np.searchsorted(cumsum, 0.85 * cumsum[-1])
        rolloff   = float(freqs[min(ri, len(freqs) - 1)])

        # ── Temporal features ─────────────────────────────────────────────
        frame_rms = np.sqrt(np.mean(spec ** 2, axis=1) + 1e-9)

        # Onset strength: normalised std of per-frame energy → high for
        # transients (knock, bark, breaking glass), low for sustained tones
        onset = float(np.std(frame_rms) / (np.mean(frame_rms) + 1e-9))

        # Periodicity via autocorrelation of frame energies
        if len(frame_rms) >= 6:
            fe    = frame_rms - np.mean(frame_rms)
            ac    = np.correlate(fe, fe, mode='full')
            ac    = ac[len(ac) // 2:]
            ac   /= ac[0] + 1e-9
            # skip lag-0; look for peak in lags 2–30 frames (~64–960 ms)
            periodicity = float(np.max(ac[2:min(30, len(ac))]))
        else:
            periodicity = 0.0

        # Frequency sweep: std of per-frame dominant frequency
        # → high for sirens (sweeping tone), low for steady tones
        if len(frames) >= 4:
            per_frame_peaks = [float(freqs[np.argmax(f)]) for f in frames]
            freq_sweep = float(np.std(per_frame_peaks))
        else:
            freq_sweep = 0.0

        return dict(
            centroid=centroid, flatness=flatness,
            peak_freq=peak_freq, tonal_ratio=tonal_ratio, rolloff=rolloff,
            onset=onset, periodicity=periodicity, freq_sweep=freq_sweep,
            b_sub=b_sub, b_bass=b_bass, b_lo=b_lo,
            b_mid=b_mid, b_hi=b_hi, b_air=b_air,
        )

    # ------------------------------------------------------------------
    # FFT / spectral rule-based classifier
    # ------------------------------------------------------------------

    def _fft_classify(self, audio: np.ndarray, sr: int, rms: float, speech_active: bool = False) -> dict:
        f = self._extract_features(audio, sr)

        centroid   = f['centroid']
        flatness   = f['flatness']
        peak_freq  = f['peak_freq']
        tonal      = f['tonal_ratio']
        rolloff    = f['rolloff']
        onset      = f['onset']
        periodic   = f['periodicity']
        sweep      = f['freq_sweep']
        b_bass     = f['b_bass']
        b_lo       = f['b_lo']
        b_mid      = f['b_mid']
        b_hi       = f['b_hi']
        b_air      = f['b_air']

        def out(sound_class, label, icon, urgency, conf):
            return dict(sound_class=sound_class, label=label, icon=icon,
                        urgency=urgency, confidence=conf)

        # ── Safety-critical ──────────────────────────────────────────────

        # Fire alarm / Smoke detector
        # Fingerprint: strong tonal peak at 2600–3600 Hz (T3 alarm tone),
        # very low flatness (it's almost a pure tone), pulsing periodicity.
        if ((2500 <= peak_freq <= 3700) or b_hi > 0.32) and tonal > 4.0 and flatness < 0.22:
            return out('fire_alarm', 'Fire alarm', '🔥', 'critical', 0.88)

        # Siren
        # Fingerprint: frequency sweeps continuously (large freq_sweep),
        # energy concentrated in mid range, periodic wail.
        if sweep > 220 and 400 < centroid < 3500 and periodic > 0.22:
            return out('siren', 'Siren', '🚑', 'critical', 0.82)

        # Car horn
        # Fingerprint: strong sustained tone at 280–750 Hz, very tonal,
        # low onset (sustained, not bursty).
        if 250 <= peak_freq <= 780 and tonal > 7.0 and flatness < 0.13 and onset < 0.55:
            return out('car_horn', 'Car horn', '📢', 'critical', 0.78)

        # Glass breaking
        # Fingerprint: broadband noise burst (high flatness), energy pushed
        # into high frequencies, short transient (high onset), loud.
        if flatness > 0.32 and centroid > 1800 and onset > 0.65 and rms > 0.02:
            return out('glass_breaking', 'Glass breaking', '💥', 'critical', 0.72)

        # ── Social ───────────────────────────────────────────────────────
        # These rules are SKIPPED when speech is active because human speech
        # shares centroid, onset, and band energy ranges with all of them.
        # Safety-critical rules above are never skipped.

        if not speech_active:
            # Telephone ringing: very tonal, highly periodic, 650–3300 Hz.
            # Speech is not that tonal (tonal > 9) at those frequencies.
            if tonal > 9.0 and flatness < 0.11 and 650 <= peak_freq <= 3300 and periodic > 0.42:
                return out('telephone', 'Phone ringing', '📱', 'social', 0.72)

            # Doorbell: tonal, 700–4500 Hz, high-mid energy.
            if 650 <= peak_freq <= 4600 and tonal > 5.0 and flatness < 0.22 and b_hi > 0.18 and rms > 0.004:
                return out('doorbell', 'Doorbell', '🔔', 'social', 0.68)

            # Knock / Tap: sharp isolated transient — very high onset (speech
            # plosives don't sustain onset that high over a 5-second window).
            if onset > 0.92 and centroid < 1100 and (b_bass + b_lo) > 0.42:
                return out('knock', 'Knock', '🚪', 'social', 0.68)

            # Baby crying: sustained, 280–700 Hz fundamental, periodic + high
            # harmonics (b_hi distinguishes it from speech which fades there).
            if 280 <= peak_freq <= 700 and periodic > 0.45 and b_lo > 0.12 and b_hi > 0.08:
                return out('baby_crying', 'Baby crying', '👶', 'social', 0.65)

            # Dog barking: sharp repetitive bursts — onset must be much higher
            # than speech syllables, and flatness stays low (tonal bursts).
            if onset > 0.72 and 220 < centroid < 1800 and periodic > 0.22 and flatness < 0.30:
                return out('dog_barking', 'Dog barking', '🐕', 'social', 0.62)

            # Applause: broadband noise, steady, mid–high centroid.
            if flatness > 0.26 and onset < 0.38 and centroid > 1000 and rms > 0.008:
                return out('applause', 'Applause', '👏', 'social', 0.58)

        # ── Contextual ───────────────────────────────────────────────────

        # Microwave beep
        # Fingerprint: very tonal, short, high-pitched (> 900 Hz), quiet.
        if tonal > 8.0 and flatness < 0.11 and peak_freq > 850 and rms < 0.06:
            return out('microwave', 'Microwave', '⏱️', 'contextual', 0.58)

        # Music
        # Fingerprint: periodic (beat/rhythm), has some tonal structure,
        # energy spread across multiple bands, not just speech range.
        if periodic > 0.42 and tonal > 2.2 and centroid > 500 and (b_mid + b_hi) > 0.28 and rms > 0.004:
            return out('music', 'Music', '🎵', 'contextual', 0.52)

        # Loud unidentified sound
        if rms > 0.045 and tonal > 1.8:
            return out('tonal_sound', 'Loud sound', '🔉', 'contextual', 0.42)

        # Quiet ambient / background sound — still worth reporting
        if rms >= 0.003:
            return out('ambient', 'Ambient sound', '🔊', 'contextual', 0.32)

        return self._empty_result()

    # ------------------------------------------------------------------
    # AST model (override layer)
    # ------------------------------------------------------------------

    def _ast_classify(self, audio_16k: np.ndarray) -> tuple:
        """
        Returns (match_dict | None, speech_detected: bool).
        Scans all top-10 predictions for:
          - Speech keywords → sets speech_detected=True (suppresses social FFT rules)
          - LABEL_MAP keywords → returns the first match as the result
        """
        try:
            preds = self.pipe(audio_16k, sampling_rate=16000)
            speech_detected = False
            first_match = None
            for pred in preds:
                label_str = pred['label'].lower()
                score = float(pred['score'])
                # Speech gate check (scan all top-10, not just until first env match)
                if score > 0.06 and any(kw in label_str for kw in SPEECH_KEYWORDS):
                    speech_detected = True
                # Environmental sound match (keep the first/highest-score one)
                if first_match is None:
                    for keyword, info in LABEL_MAP:
                        if keyword in label_str and score >= 0.05:
                            first_match = dict(
                                sound_class=info['sound_class'],
                                label=info['label'],
                                icon=info['icon'],
                                urgency=info['urgency'],
                                confidence=score,
                            )
                            break
            return first_match, speech_detected
        except Exception as e:
            logger.error(f'AST inference error: {e}')
            return None, False

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _empty_result(self) -> dict:
        return dict(
            sound_class='silence', label='', icon='',
            urgency='contextual', direction_deg=-1, energy=0.0, confidence=0.0,
        )
