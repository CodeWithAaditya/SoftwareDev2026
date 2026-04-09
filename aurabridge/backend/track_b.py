"""
Track B: Emotion extraction + ASR, activated on user button press.
Falls back gracefully through HuBERT → SpeechBrain → acoustic heuristics.
"""

import numpy as np
import logging
import re
from audio_utils import compute_f0, compute_spectral_features, resample

logger = logging.getLogger(__name__)

EMOTION_LABELS = ['angry', 'happy', 'sad', 'fearful', 'excited', 'neutral', 'surprised']

TEXT_EMOTION_LEXICON = {
    'angry': {
        'hate', 'mad', 'angry', 'annoyed', 'furious', 'upset', 'ridiculous',
        'stupid', 'damn', 'frustrated', 'seriously', 'unacceptable',
    },
    'happy': {
        'happy', 'glad', 'love', 'great', 'awesome', 'nice', 'good', 'sweet',
        'wonderful', 'thanks', 'thank', 'perfect', 'excellent',
    },
    'sad': {
        'sad', 'sorry', 'miss', 'lonely', 'tired', 'hurt', 'cry', 'crying',
        'bad', 'awful', 'depressed', 'down',
    },
    'fearful': {
        'scared', 'afraid', 'worried', 'nervous', 'anxious', 'panic', 'careful',
        'danger', 'unsafe', 'concerned',
    },
    'excited': {
        'wow', 'yes', 'lets', "let's", 'amazing', 'excited', 'cant', "can't",
        'finally', 'incredible', 'ready',
    },
    'surprised': {
        'what', 'whoa', 'seriously', 'really', 'suddenly', 'unexpected',
        'surprised', 'no way',
    },
}

NEGATIONS = {'not', "don't", "didn't", "isn't", "wasn't", 'never', 'no', "can't", "won't"}
INTENSIFIERS = {'very', 'so', 'really', 'super', 'extremely', 'totally'}


class TrackB:
    def __init__(self):
        self.whisper_model = None
        self.emotion_model = None
        self.emotion_processor = None
        self.emotion_mode = 'heuristic'  # 'hubert' | 'speechbrain' | 'heuristic'
        self._load_whisper()
        self._load_emotion_model()

    # ------------------------------------------------------------------
    # Model loading with fallback chain
    # ------------------------------------------------------------------

    def _load_whisper(self):
        try:
            from faster_whisper import WhisperModel
            self.whisper_model = WhisperModel('base', device='cpu', compute_type='int8')
            logger.info("faster-whisper loaded (base)")
        except Exception as e:
            logger.warning(f"faster-whisper unavailable ({e}), ASR disabled")

    def _load_emotion_model(self):
        # Try HuBERT-based classifier first
        try:
            from transformers import pipeline
            self.emotion_pipeline = pipeline(
                'audio-classification',
                model='superb/hubert-large-superb-er',
                device=-1,  # CPU
            )
            self.emotion_mode = 'hubert'
            logger.info("HuBERT emotion model loaded")
            return
        except Exception as e:
            logger.warning(f"HuBERT emotion unavailable ({e})")

        # Try SpeechBrain
        try:
            from speechbrain.pretrained import EncoderClassifier
            self.emotion_classifier = EncoderClassifier.from_hparams(
                source='speechbrain/emotion-recognition-wav2vec2-IEMOCAP',
                savedir='/tmp/speechbrain_emotion',
            )
            self.emotion_mode = 'speechbrain'
            logger.info("SpeechBrain emotion model loaded")
            return
        except Exception as e:
            logger.warning(f"SpeechBrain emotion unavailable ({e}), using acoustic heuristics")

        self.emotion_mode = 'heuristic'

    # ------------------------------------------------------------------
    # Main entry point — called every 500ms while Track B is active
    # ------------------------------------------------------------------

    def process(self, audio: np.ndarray, sr: int) -> dict:
        """
        Returns: {
            words: [{word, start, end, emotion, confidence}],
            dominant_emotion: str,
            arousal: float,
            valence: float,
        }
        """
        if len(audio) < sr * 0.3:
            return self._empty_result()

        audio_16k = resample(audio, sr, 16000)

        words = self._run_asr(audio_16k)
        transcript_text = ' '.join(w['word'] for w in words if w.get('word'))
        acoustic_emotion = self._run_emotion(audio_16k)
        text_emotion = self._run_text_emotion(transcript_text)
        emotion_result = self._blend_emotions(acoustic_emotion, text_emotion)

        dominant = emotion_result['emotion']
        conf = emotion_result['confidence']
        stamped_words = [
            {
                'word': w['word'],
                'start': w['start'],
                'end': w['end'],
                'emotion': dominant,
                'confidence': conf,
            }
            for w in words
        ]

        return dict(
            words=stamped_words,
            dominant_emotion=dominant,
            arousal=emotion_result['arousal'],
            valence=emotion_result['valence'],
        )

    # ------------------------------------------------------------------
    # ASR
    # ------------------------------------------------------------------

    def _run_asr(self, audio_16k: np.ndarray) -> list:
        if self.whisper_model is None:
            return []
        try:
            segments, _ = self.whisper_model.transcribe(
                audio_16k, word_timestamps=True, language='en', beam_size=1
            )
            words = []
            for seg in segments:
                if seg.words:
                    for w in seg.words:
                        words.append(dict(word=w.word.strip(), start=w.start, end=w.end))
            return words
        except Exception as e:
            logger.error(f"ASR error: {e}")
            return []

    # ------------------------------------------------------------------
    # Emotion
    # ------------------------------------------------------------------

    def _run_emotion(self, audio_16k: np.ndarray) -> dict:
        if self.emotion_mode == 'hubert':
            return self._hubert_emotion(audio_16k)
        elif self.emotion_mode == 'speechbrain':
            return self._speechbrain_emotion(audio_16k)
        else:
            return self._heuristic_emotion(audio_16k, 16000)

    def _hubert_emotion(self, audio_16k: np.ndarray) -> dict:
        try:
            result = self.emotion_pipeline(audio_16k, sampling_rate=16000)
            top = result[0]
            label_raw = top['label'].lower()
            # Map SUPERB labels to our set
            label_map = {'ang': 'angry', 'hap': 'happy', 'sad': 'sad', 'neu': 'neutral',
                         'fea': 'fearful', 'exc': 'excited', 'sur': 'surprised',
                         'angry': 'angry', 'happy': 'happy', 'neutral': 'neutral', 'sad': 'sad'}
            emotion = label_map.get(label_raw, 'neutral')
            confidence = float(top['score'])
            arousal, valence = self._emotion_to_av(emotion)
            return dict(emotion=emotion, confidence=confidence, arousal=arousal, valence=valence)
        except Exception as e:
            logger.error(f"HuBERT inference error: {e}")
            return self._heuristic_emotion(audio_16k, 16000)

    def _speechbrain_emotion(self, audio_16k: np.ndarray) -> dict:
        try:
            import torch
            tensor = torch.tensor(audio_16k).unsqueeze(0)
            out_prob, score, index, label = self.emotion_classifier.classify_batch(tensor)
            emotion = label[0].lower()
            label_map = {'ang': 'angry', 'hap': 'happy', 'sad': 'sad', 'neu': 'neutral'}
            emotion = label_map.get(emotion, emotion)
            arousal, valence = self._emotion_to_av(emotion)
            return dict(emotion=emotion, confidence=float(score[0]), arousal=arousal, valence=valence)
        except Exception as e:
            logger.error(f"SpeechBrain inference error: {e}")
            return self._heuristic_emotion(audio_16k, 16000)

    def _heuristic_emotion(self, audio: np.ndarray, sr: int) -> dict:
        """
        Acoustic heuristics when no ML model is available.
        Based on well-established acoustic-emotion correlates from the literature.
        """
        try:
            f0 = compute_f0(audio, sr)
            spec = compute_spectral_features(audio, sr)

            mean_f0 = f0['mean_f0']
            f0_range = f0['range_f0']
            rms = spec['rms']
            flux = spec['flux']
            centroid = spec['centroid']

            # Normalise to rough z-scores using typical speech ranges
            rms_norm = np.clip(rms / 0.05, 0, 3)
            f0_norm = np.clip(mean_f0 / 200, 0, 3) if mean_f0 > 0 else 0
            range_norm = np.clip(f0_range / 100, 0, 3) if f0_range > 0 else 0
            flux_norm = np.clip(flux / 500, 0, 3)
            bright_norm = np.clip(centroid / 2000, 0, 3)

            # Arousal: driven by energy, F0, flux
            arousal = float(np.clip((rms_norm + range_norm + flux_norm) / 3, 0, 1))
            # Valence: bright/high F0 → positive; low/flat → negative
            valence = float(np.clip((f0_norm + bright_norm) / 2 - 0.5, -1, 1))

            # Rule-based emotion from arousal/valence quadrants
            if arousal > 0.6 and valence < 0:
                emotion, conf = 'angry', 0.55
            elif arousal > 0.6 and valence >= 0:
                emotion, conf = 'excited', 0.5
            elif arousal < 0.3 and valence < 0:
                emotion, conf = 'sad', 0.5
            elif arousal < 0.3 and valence >= 0:
                emotion, conf = 'neutral', 0.6
            elif rms_norm < 0.2:
                emotion, conf = 'fearful', 0.45
            else:
                emotion, conf = 'neutral', 0.65

            return dict(emotion=emotion, confidence=conf, arousal=arousal, valence=valence)
        except Exception:
            return dict(emotion='neutral', confidence=0.5, arousal=0.3, valence=0.0)

    def _run_text_emotion(self, transcript: str) -> dict:
        tokens = re.findall(r"[a-z']+", (transcript or '').lower())
        if not tokens:
            return dict(emotion='neutral', confidence=0.0, arousal=0.3, valence=0.0)

        scores = {emotion: 0.0 for emotion in EMOTION_LABELS}

        for i, token in enumerate(tokens):
            boost = 1.0
            if i > 0 and tokens[i - 1] in INTENSIFIERS:
                boost += 0.35
            negated = any(tokens[j] in NEGATIONS for j in range(max(0, i - 2), i))

            for emotion, lexicon in TEXT_EMOTION_LEXICON.items():
                if token not in lexicon:
                    continue

                if negated:
                    if emotion in {'happy', 'excited'}:
                        scores['sad'] += 0.7 * boost
                        scores['angry'] += 0.3 * boost
                    elif emotion in {'sad', 'fearful', 'angry'}:
                        scores['neutral'] += 0.4 * boost
                    else:
                        scores[emotion] += 0.3 * boost
                else:
                    scores[emotion] += boost

        if len(tokens) <= 3:
            # Short utterances are often semantically ambiguous, so avoid over-trusting text.
            for emotion in scores:
                scores[emotion] *= 0.7

        top_emotion = max(scores, key=scores.get)
        top_score = scores[top_emotion]
        total_score = sum(scores.values())
        if top_score <= 0:
            return dict(emotion='neutral', confidence=0.0, arousal=0.3, valence=0.0)

        confidence = float(np.clip(top_score / max(total_score, 1.0), 0.0, 0.95))
        arousal, valence = self._emotion_to_av(top_emotion)
        return dict(emotion=top_emotion, confidence=confidence, arousal=arousal, valence=valence)

    def _blend_emotions(self, acoustic: dict, text: dict) -> dict:
        text_weight = float(np.clip(text.get('confidence', 0.0), 0.0, 0.75))
        acoustic_weight = float(np.clip(acoustic.get('confidence', 0.0), 0.2, 1.0))

        combined_scores = {emotion: 0.0 for emotion in EMOTION_LABELS}
        combined_scores[acoustic.get('emotion', 'neutral')] += acoustic_weight
        combined_scores[text.get('emotion', 'neutral')] += text_weight

        emotion = max(combined_scores, key=combined_scores.get)
        total_weight = max(acoustic_weight + text_weight, 1e-6)
        confidence = float(np.clip(combined_scores[emotion] / total_weight, 0.0, 0.98))
        arousal = float(np.clip(
            (acoustic.get('arousal', 0.3) * acoustic_weight + text.get('arousal', 0.3) * text_weight)
            / total_weight,
            0.0,
            1.0,
        ))
        valence = float(np.clip(
            (acoustic.get('valence', 0.0) * acoustic_weight + text.get('valence', 0.0) * text_weight)
            / total_weight,
            -1.0,
            1.0,
        ))

        return dict(emotion=emotion, confidence=confidence, arousal=arousal, valence=valence)

    def _emotion_to_av(self, emotion: str) -> tuple[float, float]:
        """Map discrete emotion to (arousal, valence) for debrief display."""
        av_map = {
            'angry':     (0.8, -0.7),
            'happy':     (0.6,  0.8),
            'sad':       (0.2, -0.6),
            'fearful':   (0.7, -0.5),
            'excited':   (0.9,  0.7),
            'neutral':   (0.3,  0.1),
            'surprised': (0.7,  0.2),
        }
        return av_map.get(emotion, (0.3, 0.0))

    def _empty_result(self) -> dict:
        return dict(words=[], dominant_emotion='neutral', arousal=0.3, valence=0.0)
