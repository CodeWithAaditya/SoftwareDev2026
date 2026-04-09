"""
AuraBridge FastAPI WebSocket server.

Flow:
  - Client connects → Track A starts running on every incoming audio chunk
  - Client sends {action: "start_track_b"} → Track B activates
  - Client sends {action: "stop_track_b"} → Track B deactivates
  - Client sends {type: "audio", data: "<base64 PCM>", timestamp: N} → audio buffer updated
  - Server → Client:
      {type:"track_a", label, icon, urgency, direction_deg, energy, confidence}
      {type:"track_b_word", word, start, end, emotion, confidence}
      {type:"track_b_emotion", emotion, arousal, valence}
"""

import asyncio
import base64
import json
import logging
import re
import time
from collections import deque

import numpy as np
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from audio_utils import decode_audio_bytes
from track_a import TrackA
from track_b import TrackB

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="AuraBridge Backend")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Audio buffer: circular, ~5 seconds at 22050 Hz
# ---------------------------------------------------------------------------

SR_CAPTURE = 22050
BUFFER_SECONDS = 5
BUFFER_LEN = SR_CAPTURE * BUFFER_SECONDS

TRACK_A_INTERVAL = 0.75  # seconds between Track A inference runs
TRACK_B_INTERVAL = 1.0   # seconds between Track B inference runs (1s = enough audio for whisper)
TRACK_B_WORD_MEMORY = 32

SENTENCE_END_CHARS = frozenset('.?!…')
MAX_SENTENCE_WORDS = 20  # hard cap — flush even without a detected boundary

# Lazy load models once at startup
_track_a: TrackA | None = None
_track_b: TrackB | None = None


@app.on_event("startup")
async def load_models():
    global _track_a, _track_b
    logger.info("Loading Track A model...")
    _track_a = TrackA()
    logger.info("Loading Track B model...")
    _track_b = TrackB()
    logger.info("Models ready")


@app.get("/health")
async def health():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# WebSocket handler
# ---------------------------------------------------------------------------

@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    logger.info("Client connected")

    audio_buffer = deque(maxlen=BUFFER_LEN)
    track_b_active = False
    track_b_running = False
    last_track_a = 0.0
    last_track_b = 0.0
    total_samples_received = 0
    last_track_b_word_end = 0.0
    last_direction_deg = -1.0
    track_b_word_history: deque[str] = deque(maxlen=TRACK_B_WORD_MEMORY)

    # Sentence-level accumulator: words are held until a sentence boundary is
    # detected so the whole sentence can be emitted with one consistent emotion.
    sentence_buffer: list[dict] = []
    sentence_emotions: list[tuple[str, float]] = []  # (emotion, confidence) per run

    def normalise_word(word: str) -> str:
        return re.sub(r"[^a-z0-9']+", "", (word or "").strip().lower())

    def filter_new_words(words: list[dict]) -> list[dict]:
        cleaned_words = []
        normalised_words = []

        for word in words:
            word_text = (word.get('word') or '').strip()
            norm = normalise_word(word_text)
            if not word_text or not norm:
                continue
            cleaned_words.append(word)
            normalised_words.append(norm)

        if not cleaned_words:
            return []

        history = list(track_b_word_history)
        max_overlap = min(len(history), len(normalised_words))
        overlap = 0

        for size in range(max_overlap, 0, -1):
            if history[-size:] == normalised_words[:size]:
                overlap = size
                break

        new_words = cleaned_words[overlap:]
        for norm in normalised_words[overlap:]:
            track_b_word_history.append(norm)
        return new_words

    async def send(msg: dict):
        try:
            await ws.send_text(json.dumps(msg))
        except Exception:
            pass

    async def flush_sentence():
        """Emit all buffered words with a single dominant emotion, then clear."""
        if not sentence_buffer:
            return
        emotion_scores: dict[str, float] = {}
        for emotion, conf in sentence_emotions:
            emotion_scores[emotion] = emotion_scores.get(emotion, 0.0) + conf
        dominant = max(emotion_scores, key=emotion_scores.get) if emotion_scores else 'neutral'
        total = sum(emotion_scores.values()) or 1.0
        dominant_conf = float(np.clip(emotion_scores[dominant] / total, 0.3, 0.98))
        for w in sentence_buffer:
            await send({
                'type': 'track_b_word',
                'word': w['word'],
                'start': float(w['start']),
                'end': float(w['end']),
                'emotion': dominant,
                'confidence': dominant_conf,
            })
        sentence_buffer.clear()
        sentence_emotions.clear()

    async def run_track_a():
        if not audio_buffer or _track_a is None:
            return
        audio = np.array(list(audio_buffer), dtype=np.float32)
        result = await asyncio.get_event_loop().run_in_executor(
            None, _track_a.classify, audio, SR_CAPTURE
        )
        # Always send — frontend needs silence messages to clear badges.
        # direction_deg comes from the stereo decode (last_direction_deg), not
        # from Track A's mono-only estimate which always returns -1.
        await send({
            'type': 'track_a',
            'sound_class': result.get('sound_class', 'silence'),
            'label': result.get('label', ''),
            'icon': result.get('icon', ''),
            'urgency': result.get('urgency', 'contextual'),
            'direction_deg': last_direction_deg,
            'energy': float(result.get('energy', 0)),
            'confidence': float(result.get('confidence', 0)),
        })

    async def run_track_b():
        nonlocal track_b_running, last_track_b_word_end
        if not audio_buffer or _track_b is None:
            return
        track_b_running = True
        try:
            audio = np.array(list(audio_buffer), dtype=np.float32)
            buffer_start_sec = max(0.0, (total_samples_received - len(audio)) / SR_CAPTURE)
            result = await asyncio.get_event_loop().run_in_executor(
                None, _track_b.process, audio, SR_CAPTURE
            )

            # Emotion meters / button glow update independently of sentence flush
            await send({
                'type': 'track_b_emotion',
                'emotion': result.get('dominant_emotion', 'neutral'),
                'arousal': float(result.get('arousal', 0.3)),
                'valence': float(result.get('valence', 0.0)),
            })

            timed_words = []
            for w in result.get('words', []):
                timed_word = dict(w)
                timed_word['absolute_start'] = buffer_start_sec + float(w.get('start', 0.0))
                timed_word['absolute_end'] = buffer_start_sec + float(w.get('end', 0.0))
                timed_words.append(timed_word)

            new_words = []
            for w in filter_new_words(timed_words):
                absolute_end = float(w.get('absolute_end', 0.0))
                if absolute_end <= last_track_b_word_end + 0.2:
                    continue
                new_words.append(w)
                last_track_b_word_end = absolute_end

            if new_words:
                # Accumulate words and record this run's emotion vote
                sentence_buffer.extend(new_words)
                sentence_emotions.append((
                    result.get('dominant_emotion', 'neutral'),
                    float(result.get('confidence', 0.5)),
                ))

                # Flush when a sentence boundary is detected
                last_word_text = new_words[-1].get('word', '').rstrip()
                sentence_ended = (
                    (last_word_text and last_word_text[-1] in SENTENCE_END_CHARS)
                    or len(sentence_buffer) >= MAX_SENTENCE_WORDS
                )
                if sentence_ended:
                    await flush_sentence()
            else:
                # No new words this run → speech pause → end of sentence
                await flush_sentence()
        finally:
            track_b_running = False

    try:
        while True:
            raw = await ws.receive_text()

            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue

            # Control messages
            if msg.get('action') == 'start_track_b':
                track_b_active = True
                last_track_b_word_end = 0.0
                track_b_word_history.clear()
                sentence_buffer.clear()
                sentence_emotions.clear()
                logger.info("Track B activated")
                continue

            if msg.get('action') == 'stop_track_b':
                track_b_active = False
                last_track_b_word_end = 0.0
                track_b_word_history.clear()
                await flush_sentence()  # emit any words still buffered
                logger.info("Track B deactivated")
                continue

            # Audio chunk
            if msg.get('type') == 'audio' and msg.get('data'):
                try:
                    raw_bytes = base64.b64decode(msg['data'])
                    chunk, direction_deg = decode_audio_bytes(raw_bytes, sr_out=SR_CAPTURE)
                    last_direction_deg = direction_deg
                    if len(chunk) > 0:
                        audio_buffer.extend(chunk.tolist())
                        total_samples_received += len(chunk)
                except Exception as e:
                    logger.debug(f"Audio decode error: {e}")
                    continue

                now = time.monotonic()

                # Track A: run every TRACK_A_INTERVAL seconds
                if now - last_track_a >= TRACK_A_INTERVAL:
                    last_track_a = now
                    asyncio.create_task(run_track_a())

                # Track B: run every TRACK_B_INTERVAL seconds when active
                if track_b_active and not track_b_running and now - last_track_b >= TRACK_B_INTERVAL:
                    last_track_b = now
                    asyncio.create_task(run_track_b())

    except WebSocketDisconnect:
        logger.info("Client disconnected")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False)
