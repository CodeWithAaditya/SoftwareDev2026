"""
Track A: Ambient sound classification using AST (Audio Spectrogram Transformer).
Falls back gracefully to heuristic if the model is unavailable.
"""

import numpy as np
import logging
from audio_utils import estimate_direction, resample

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# AudioSet label → our display mapping
# Matched by substring against AST model output labels (case-insensitive).
# Order matters: first match wins, so more specific patterns go first.
# ---------------------------------------------------------------------------

LABEL_MAP = [
    # Safety-critical
    ('fire alarm',      dict(sound_class='fire_alarm',     label='Fire alarm',     icon='🔥', urgency='critical')),
    ('smoke detector',  dict(sound_class='smoke_detector', label='Smoke detector', icon='🚨', urgency='critical')),
    ('smoke alarm',     dict(sound_class='smoke_detector', label='Smoke detector', icon='🚨', urgency='critical')),
    ('siren',           dict(sound_class='siren',          label='Siren',          icon='🚑', urgency='critical')),
    ('car alarm',       dict(sound_class='car_alarm',      label='Car alarm',      icon='🚨', urgency='critical')),
    ('car horn',        dict(sound_class='car_horn',       label='Car horn',       icon='📢', urgency='critical')),
    ('glass',           dict(sound_class='glass_breaking', label='Glass breaking', icon='💥', urgency='critical')),
    # Social cues
    ('doorbell',        dict(sound_class='doorbell',       label='Doorbell',       icon='🔔', urgency='social')),
    ('knock',           dict(sound_class='knock',          label='Knock',          icon='🚪', urgency='social')),
    ('crying',          dict(sound_class='baby_crying',    label='Baby crying',    icon='👶', urgency='social')),
    ('baby',            dict(sound_class='baby_crying',    label='Baby crying',    icon='👶', urgency='social')),
    ('dog',             dict(sound_class='dog_barking',    label='Dog barking',    icon='🐕', urgency='social')),
    ('telephone',       dict(sound_class='telephone',      label='Telephone',      icon='📱', urgency='social')),
    ('ringtone',        dict(sound_class='telephone',      label='Telephone',      icon='📱', urgency='social')),
    ('applause',        dict(sound_class='applause',       label='Applause',       icon='👏', urgency='social')),
    # Contextual
    ('microwave',       dict(sound_class='microwave',      label='Microwave',      icon='⏱️', urgency='contextual')),
]


class TrackA:
    def __init__(self):
        self.pipe = None
        self._load_model()

    def _load_model(self):
        try:
            from transformers import pipeline
            self.pipe = pipeline(
                "audio-classification",
                model="MIT/ast-finetuned-audioset-10-10-0.4593",
                top_k=10,
            )
            logger.info("AST audio classifier loaded")
            self.ast_ok = True
        except Exception as e:
            logger.warning(f"AST model not available ({e}), using heuristic fallback")
            self.ast_ok = False

    def classify(self, audio: np.ndarray, sr: int) -> dict:
        if len(audio) < sr * 0.1:
            return self._empty_result()

        audio_16k = resample(audio, sr, 16000)
        direction = estimate_direction(audio, sr)
        energy = float(np.sqrt(np.mean(audio_16k ** 2)))

        if self.ast_ok:
            result = self._ast_classify(audio_16k, energy)
        else:
            result = self._heuristic_classify(audio_16k, energy)

        result.update(direction)
        result['energy'] = energy
        return result

    def _ast_classify(self, audio_16k: np.ndarray, energy: float) -> dict:
        try:
            preds = self.pipe(audio_16k, sampling_rate=16000)
            for pred in preds:
                label_str = pred['label'].lower()
                score = float(pred['score'])
                for keyword, info in LABEL_MAP:
                    if keyword in label_str and score >= 0.05:
                        return dict(
                            sound_class=info['sound_class'],
                            label=info['label'],
                            icon=info['icon'],
                            urgency=info['urgency'],
                            confidence=score,
                        )
            return self._empty_result()
        except Exception as e:
            logger.error(f"AST inference error: {e}")
            return self._heuristic_classify(audio_16k, energy)

    def _heuristic_classify(self, audio: np.ndarray, energy: float) -> dict:
        try:
            import librosa
            rms = librosa.feature.rms(y=audio, hop_length=160)[0]
            rms_var = float(np.std(rms))
            if energy > 0.02 and rms_var > 0.01:
                return dict(sound_class='loud_sound', label='Loud sound detected',
                            icon='🔊', urgency='social', confidence=0.6)
            elif energy > 0.05:
                return dict(sound_class='very_loud', label='Very loud sound',
                            icon='📢', urgency='critical', confidence=0.5)
        except Exception:
            pass
        if energy > 0.005:
            return dict(sound_class='sound', label='Sound detected',
                        icon='🔊', urgency='contextual', confidence=0.4)
        return self._empty_result()

    def _empty_result(self) -> dict:
        return dict(
            sound_class='silence', label='', icon='',
            urgency='contextual', direction_deg=-1, energy=0.0, confidence=0.0
        )
