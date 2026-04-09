# EmoBridge — Deep Technical Dive
### Real-Time Prosody & Emotion Layer for Deaf Communication

---

## System Overview

EmoBridge runs a continuous, low-latency pipeline:

```
Microphone Audio Stream
        ↓
  Preprocessing & VAD
        ↓
  Acoustic Feature Extraction  ←— FFT / STFT / LPC / Pitch Tracking
        ↓
  Emotion Classification Model  ←— LSTM / Transformer on IEMOCAP
        ↓
  ASR Transcript  ←— Whisper (parallel stream)
        ↓
  Fusion & Display Layer  ←— Annotated transcript + live emotion UI
```

Everything from mic to display targets **< 300ms end-to-end latency** — fast enough to feel synchronous with speech.

---

## Stage 1: Audio Capture & Preprocessing

### Sampling
- Sample rate: **16,000 Hz** (16 kHz) — sufficient for speech (voice fundamentals are 85–255 Hz, formants up to ~4 kHz; 16 kHz captures all of this with headroom)
- Bit depth: 16-bit PCM
- Frame size: **25ms** windows, **10ms** hop (standard in speech processing — balances temporal resolution vs. spectral resolution)
- Buffer: circular ring buffer to enable continuous streaming without gaps

### Voice Activity Detection (VAD)
Before doing any heavy processing, filter silence. Two options:
- **WebRTC VAD** (Google's open-source C library, available in Python via `webrtcvad`) — fast, lightweight, runs in real-time
- **Silero VAD** (neural network, ~1MB, extremely accurate) — better false-positive rejection in noisy environments

VAD gates the pipeline — only run feature extraction when someone is actually speaking. This saves battery and reduces spurious emotion detections.

### Noise Handling
- **Spectral subtraction**: estimate noise floor from silence frames, subtract it from the speech spectrum
  - Compute mean power spectrum during silence windows
  - Subtract (in dB domain) from incoming frames: `S_clean(f) = S_noisy(f) - S_noise(f)`
- **Pre-emphasis filter**: apply first-order high-pass filter `y[n] = x[n] - 0.97 * x[n-1]` to boost high-frequency formants that are naturally attenuated — makes formant estimation more accurate

---

## Stage 2: Acoustic Feature Extraction — The Signal Processing Core

This is where Fourier analysis does the heavy lifting. Every feature below is either derived from FFT or closely related.

### 2a. Short-Time Fourier Transform (STFT)

The STFT is the foundational transformation — it converts the raw time-domain signal into a **time-frequency representation**.

**How it works:**
1. Slice audio into overlapping frames (25ms window, 10ms hop)
2. Apply **Hann window** to each frame: `w[n] = 0.5(1 - cos(2πn / N))` — tapers edges to zero, prevents spectral leakage from abrupt frame boundaries
3. Apply FFT to each windowed frame: `X[k] = Σ x[n] * e^(-j2πkn/N)`
4. Output: complex spectrum → take magnitude → **spectrogram** (time × frequency × magnitude)

For 16 kHz audio with N=400 (25ms), the FFT gives 201 unique frequency bins (0–8 kHz).

**Why this matters for emotion:**
- Emotional states cause measurable changes in the **spectral shape** of speech
- Anger: elevated high-frequency energy (2–4 kHz), higher overall intensity
- Sadness: lower F0, subdued high-frequency energy, slower spectral flux
- Excitement: rapidly shifting spectrum, high flux, broader harmonic spread

### 2b. Mel-Frequency Cepstral Coefficients (MFCCs)

MFCCs are the most widely used speech feature — they compress the spectral envelope into a compact, perceptually-weighted vector.

**Step-by-step:**
1. Take the magnitude spectrogram from STFT
2. Apply **Mel filterbank**: 40 triangular filters spaced on the **Mel scale** `M(f) = 2595 * log10(1 + f/700)` — more filters at low frequencies (where human perception is most sensitive), fewer at high
3. Take the **log** of each filter energy (log-compression approximates how loudness is perceived)
4. Apply **Discrete Cosine Transform (DCT)** to the log filterbank energies → produces MFCCs
   - DCT decorrelates the filterbank outputs and compresses them — keep only first 13 coefficients (higher coefficients carry less perceptual info)
5. Compute **delta (Δ) and delta-delta (ΔΔ) MFCCs** — first and second derivatives over time → capture how the spectrum is changing, not just its current state

**Final feature vector per frame:** 13 MFCCs + 13 Δ + 13 ΔΔ = **39 values**

MFCCs encode the **vocal tract shape** which changes with emotion (e.g., jaw dropping in surprise changes all formants simultaneously).

**Libraries:** `librosa` (Python), `torchaudio`, `speechbrain`

### 2c. Fundamental Frequency (F0) / Pitch Tracking

The pitch of a voice is the single strongest correlate of emotion — it rises with excitement/anger, drops with sadness, becomes irregular with fear/anxiety.

**Method: YIN Algorithm**
- Computes the **autocorrelation** of the signal: `r(τ) = Σ x[t] * x[t+τ]`
- A periodic signal (voiced speech) has a strong peak in autocorrelation at lag τ = 1/F0
- YIN improves on raw autocorrelation with a "difference function" and cumulative normalization to reduce octave errors
- Output: F0 in Hz, per frame, with a confidence/voicing probability score

**Method: CREPE (Neural Pitch Tracker)**
- A CNN trained directly on raw audio to predict pitch
- More accurate than YIN especially for emotional/expressive speech where pitch trajectory is complex
- Runs on-device (TF Lite model, ~25MB)
- **Library:** `crepe` (Python), available as TF Lite for mobile

**Features derived from F0:**
- **Mean F0** — baseline pitch level (higher in women, children; rises with arousal)
- **F0 range** — distance between min and max pitch in an utterance (wider range = more expressive emotion)
- **F0 slope / trajectory** — rising pitch = question/surprise; falling pitch = statement/sadness
- **F0 jitter** — cycle-to-cycle variability (high jitter = fear, nervousness, crying)
- **Speaking rate** (syllable rate) — derived from F0 voicing onset/offset patterns

### 2d. Formant Analysis (F1, F2, F3)

Formants are the resonant frequencies of the vocal tract — they change based on the shape of the mouth, jaw, tongue, and lips. Different emotions cause characteristic muscular tension patterns that shift formants.

**Method: Linear Predictive Coding (LPC)**
- Model the vocal tract as an all-pole linear filter with p poles (typically p=10–14 for speech)
- LPC analysis finds filter coefficients `a_k` that minimize prediction error: `ŝ[n] = -Σ a_k * s[n-k]`
- **LPC spectrum** is a smooth envelope of the real spectrum — peaks correspond to formant locations
- Find peaks of LPC spectrum → F1 (lowest), F2, F3

**Emotional correlates:**
- **F1 (250–800 Hz)** — correlates with jaw opening. Fear/surprise → open jaw → higher F1
- **F2 (700–2500 Hz)** — correlates with tongue front-back position. Tension affects F2 trajectory
- **F1×F2 vowel space** — the "vowel space area" (area of the polygon traced by F1/F2 across vowels in an utterance) is a robust emotional arousal indicator — larger under high arousal (anger, excitement)
- **F3 (2000–3500 Hz)** — less studied for emotion but captures laryngeal tension

**Library:** `librosa.lpc()`, `parselmouth` (Python wrapper for Praat — the gold standard acoustic analysis tool used in linguistics research)

### 2e. Spectral Features

Direct statistics computed on the magnitude spectrum:

| Feature | Formula / Method | Emotional Meaning |
|---|---|---|
| **Spectral Centroid** | `Σ(f * |X(f)|) / Σ|X(f)|` | "Brightness" of voice — higher in excitement/anger |
| **Spectral Flux** | `Σ(|X_t(f)| - |X_{t-1}(f)|)²` | Rate of spectral change — high in agitated speech |
| **Spectral Rolloff** | Frequency below which 85% of energy lies | Higher rolloff = more high-freq energy = arousal |
| **Spectral Flatness** | `geometric_mean(|X|) / arithmetic_mean(|X|)` | Closer to 1 = noise-like (whisper, fear); near 0 = tonal (calm) |
| **Zero Crossing Rate** | Count of sign changes per frame | Correlates with noisiness/breathiness |
| **RMS Energy** | `√(Σ x[n]² / N)` | Raw loudness — anger/excitement = high energy |

**Library:** all computable via `librosa.feature.*`

### 2f. Shimmer & Jitter (Voice Quality Features)

These are micro-variations in vocal output used clinically to detect voice disorders and emotionally-induced vocal changes:

- **Jitter**: cycle-to-cycle variation in **period (F0)** — `J = (1/N-1) * Σ|T_i - T_{i+1}| / T_mean`
  - High jitter → irregular vocal fold vibration → nervousness, fear, crying
- **Shimmer**: cycle-to-cycle variation in **amplitude** — similar formula on amplitude peaks
  - High shimmer → breath support problems → sadness, exhaustion

**Library:** `parselmouth` (Praat bindings) provides these directly via `praat.call()`

### 2g. Full Feature Vector Summary

Per utterance (or rolling window), we produce:

```
MFCCs (×13) + Δ-MFCCs (×13) + ΔΔ-MFCCs (×13)   = 39 dims
F0 statistics (mean, std, min, max, range, slope)   =  6 dims
Formants F1, F2, F3 (mean + std each)              =  6 dims
Spectral features (centroid, flux, rolloff, etc.)   =  6 dims
Jitter, Shimmer (global + local)                    =  4 dims
RMS energy (mean, std, max)                         =  3 dims
Speaking rate, pause duration                       =  2 dims
─────────────────────────────────────────────────
Total:                                              ~66 dims per frame/window
```

---

## Stage 3: Emotion Classification Model

### Training Data

**IEMOCAP** (Interactive Emotional Dyadic Motion Capture)
- 12 hours of audiovisual emotional speech from 10 actors
- Labels: angry, happy, sad, neutral, fearful, disgusted, surprised, frustrated, excited
- Most commonly used benchmark: typically evaluated on 4-class (angry, happy, sad, neutral) or 6-class tasks
- ~10,039 utterances

**RAVDESS** (Ryerson Audio-Visual Database of Emotional Speech and Song)
- 24 professional actors, 8 emotions, high audio quality
- 1,440 speech + 1,012 song files

**MSP-Podcast** (newer, more naturalistic)
- 100K+ utterances from podcasts — more representative of real-world speech than acted datasets

**Important note:** emotion datasets are small by ML standards. Use **transfer learning** from a pre-trained speech model.

### Model Architecture

#### Option A: Fine-tuned wav2vec 2.0 / HuBERT (Recommended)

**wav2vec 2.0** (Facebook / Meta AI) and **HuBERT** are self-supervised speech transformers pre-trained on 960 hours of LibriSpeech (for English) or 400K hours (for wav2vec 2.0 Large/XLS-R). They learn powerful speech representations without labels.

**Fine-tuning for emotion:**
```
Raw audio (16kHz)
     ↓
wav2vec 2.0 / HuBERT encoder (freeze most layers, fine-tune top 2–4)
     ↓
Mean-pool across time dimension → 768-dim or 1024-dim embedding
     ↓
Linear head → softmax over emotion classes
```

- Pre-trained weights: `facebook/wav2vec2-base-960h` or `facebook/hubert-large-ls960-ft` (HuggingFace)
- Fine-tune on IEMOCAP: typically achieves **~75–80% weighted accuracy** on 4-class emotion
- Advantage: learned speech representations capture far more than hand-crafted features alone

**Library:** HuggingFace `transformers`, `datasets`

#### Option B: LSTM on Hand-Crafted Features (Interpretable, Faster)

If you want to explain *exactly* which acoustic features drive the prediction (important for a pitch):

```
Input: sequence of 66-dim feature vectors (one per frame, ~100 frames/utterance)
     ↓
Bidirectional LSTM (2 layers, 128 hidden units each direction)
     ↓
Attention mechanism: weighted sum of LSTM hidden states
     ↓
Dense (256) → ReLU → Dropout(0.3)
     ↓
Dense (6) → Softmax → emotion probabilities
     ↓
Separate regression head → (arousal, valence) continuous scores
```

The **attention weights** are interpretable — you can show exactly which frames (and by extension which acoustic features) drove the prediction. e.g., "Model weighted heavily on frames 12–18 where F0 spiked sharply." This is great for a demo.

**Library:** PyTorch, TensorFlow/Keras

#### Option C: Hybrid — Feature-Level + Wav2vec Fusion

Concatenate hand-crafted feature vector with wav2vec2 embedding → feed into a small classifier. Best of both worlds: interpretability of hand-crafted features + power of learned representations.

### Arousal-Valence Regression (2D Emotion Space)

Rather than (or in addition to) discrete labels, predict continuous **arousal** (calm ↔ excited) and **valence** (negative ↔ positive) — the standard psycholinguistic "circumplex model of affect."

- Arousal maps well to acoustic intensity, F0 range, speaking rate
- Valence is harder — requires contextual/linguistic cues (which is where transcript fusion helps)
- Model outputs a point in 2D space → displayed as a live "emotion dot" moving across a quadrant map

**Valence improvement trick:** Fuse the acoustic emotion prediction with **sentiment analysis** on the transcript (BERT fine-tuned on SST-2 or GoEmotions). Acoustic features capture *how* something is said; NLP captures *what* — combining both dramatically improves valence accuracy.

### Real-Time Streaming Inference

Utterance-level models have latency = utterance length (1–5 sec). For real-time display:

- **Rolling window approach**: run emotion inference every 500ms on a 2-second rolling window of audio
- Use **exponential smoothing** on output probabilities to prevent jarring label flips: `p_smooth[t] = α * p[t] + (1-α) * p_smooth[t-1]` with α ≈ 0.3
- This gives a continuous, smooth emotion signal synchronized with speech

---

## Stage 4: ASR (Speech-to-Text) — Parallel Stream

Running simultaneously with emotion extraction (separate thread/process):

### OpenAI Whisper
- **Whisper Large-v3**: state-of-the-art accuracy, 99 languages, ~3% WER on English
- **Whisper.cpp**: C++ port, runs fully on-device (CPU/Metal on Mac, CoreML on iOS, GGML on Android)
- For real-time: use **faster-whisper** (CTranslate2 backend, ~4x faster) with streaming mode
- Alternatively: **Distil-Whisper** (distilled version, same accuracy, 6x faster, 50% smaller)

**Real-time trick:** Whisper is encoder-decoder (not designed for streaming). Workaround:
- Use `whisper-streaming` library (implements online decoding with local agreement)
- Or use `RealtimeSTT` library (Python) which handles chunking + partial transcripts
- Buffer words in ~3–5 word chunks, emit when confident (above probability threshold)

### Alignment: Syncing Emotion to Words

The tricky UX problem: emotion is computed per audio frame, but display is per word. You need to know which emotion state was active when each word was spoken.

**Solution — Forced Alignment:**
- `whisperX` library runs Whisper + phoneme-level forced alignment (using `wav2align` / `torchaudio` alignment)
- Gives you word-level timestamps: `"you" → [0.42s, 0.58s]`, `"need" → [0.60s, 0.82s]`
- Look up emotion prediction at the midpoint of each word's timestamp → attach emotion label per word
- Result: `[{"word": "we", "time": 0.2, "emotion": "neutral", "arousal": 0.3}, {"word": "need", "time": 0.6, "emotion": "angry", "arousal": 0.8}, ...]`

---

## Stage 5: Display Layer

### Word-Level Emotion Annotation

Each word in the transcript is colored/styled based on its emotion label:

```
Text coloring scheme (example):
  angry      →  red (#E53935) + bold
  happy      →  amber (#FFB300) + normal
  sad        →  blue (#5C6BC0) + italic
  fearful    →  purple (#8E24AA) + light
  excited    →  orange (#FB8C00) + bold
  neutral    →  grey (#757575) + normal
  surprised  →  teal (#00897B) + bold
```

Additionally: word **opacity** scales with emotion confidence — a word with 0.95 "angry" confidence renders fully red; a word with 0.51 renders as a light tint.

### Live Emotion Indicator Panel

Sidebar or top bar showing real-time state:
1. **Emotion label + icon** — updates every 500ms (smoothed)
2. **Arousal meter** — horizontal bar, calm to excited
3. **Valence meter** — horizontal bar, negative to positive
4. **2D circumplex dot** — a point moving in (arousal, valence) space — visualizes emotional trajectory over time (like a radar trace)

### Conversation History View

Each utterance / speaker turn stored with:
- Full transcript
- Dominant emotion for that turn
- Arousal/valence trajectory as a mini sparkline
- Speaker identification (if multi-speaker setup via pyannote-audio diarization)

### Conversation Emotional Arc (Session View)

At the end of a conversation, show an **emotion timeline chart**:
- X-axis: time
- Y-axis: arousal level
- Color bands: dominant emotion per segment
- Gives deaf users a retrospective "how did this conversation feel" view — useful for therapy, job debriefs, relationship conversations

---

## Stage 6: System Architecture & Tech Stack

### Mobile App (Primary Deployment)

**iOS (Swift + Core ML)**
- Capture audio: `AVAudioEngine` with tap on input bus → 16kHz PCM buffer
- Feature extraction: `Accelerate` framework for FFT (`vDSP_fft_zrip`) — extremely fast, hardware-accelerated
- Emotion model: Core ML (convert PyTorch model with `coremltools`) → runs on Neural Engine
- Whisper: `whisper.cpp` compiled as a static library → Objective-C bridge
- UI: SwiftUI with custom `Canvas` views for animated emotion display

**Android (Kotlin + TensorFlow Lite)**
- Audio: `AudioRecord` API → 16kHz PCM
- FFT: `org.jtransforms` or custom JNI C++ using FFTW
- Emotion model: TFLite (convert with `tf.lite.TFLiteConverter`) → runs on NNAPI / GPU delegate
- Whisper: `whisper.cpp` Android build or `whisper-jni`
- UI: Jetpack Compose

### Backend (Optional — for model updates + analytics)

If you want cloud-assisted processing (better accuracy, no on-device limits):
- **FastAPI** (Python) — REST + WebSocket endpoint for audio streaming
- Audio streaming: WebSocket with binary PCM chunks
- Feature extraction server: NumPy + librosa + parselmouth
- Emotion model: PyTorch served with **TorchServe** or **BentoML**
- Transcript: Faster-Whisper server-side (GPU if available)
- Latency budget: ~150ms round-trip on good LTE

### Privacy-First Architecture (Recommended)
- **Everything runs on-device** — no audio ever transmitted
- Only the transcript (text) is optionally sync'd to user's own cloud storage
- Emotion labels stored only locally, never shared

---

## Key Libraries & Frameworks Cheatsheet

| Component | Library | Language |
|---|---|---|
| FFT / spectrogram | `librosa`, `torchaudio`, `vDSP` | Python / Swift |
| MFCC extraction | `librosa.feature.mfcc()` | Python |
| Pitch tracking | `crepe`, `parselmouth` | Python |
| Formant analysis | `parselmouth` (Praat wrapper) | Python |
| LPC | `librosa.lpc()` | Python |
| VAD | `webrtcvad`, `silero-vad` | Python |
| Pre-trained speech model | `facebook/wav2vec2-base`, `facebook/hubert-large-ls960-ft` | HuggingFace |
| Emotion training | PyTorch + HuggingFace `Trainer` | Python |
| ASR (server) | `faster-whisper`, `whisperX` | Python |
| ASR (mobile) | `whisper.cpp` | C++ / iOS / Android |
| Forced alignment | `whisperX`, `torchaudio` | Python |
| Speaker diarization | `pyannote-audio` | Python |
| Model → mobile | `coremltools` (iOS), `TFLiteConverter` (Android) | Python |
| iOS audio + FFT | `AVAudioEngine`, `Accelerate/vDSP` | Swift |
| Android audio | `AudioRecord`, `TFLite` | Kotlin |

---

## Accuracy Benchmarks (What to Expect)

| Approach | Dataset | Accuracy |
|---|---|---|
| Hand-crafted features + SVM (baseline) | IEMOCAP 4-class | ~60–65% |
| Hand-crafted features + LSTM | IEMOCAP 4-class | ~65–70% |
| Fine-tuned wav2vec 2.0 base | IEMOCAP 4-class | ~75–78% |
| Fine-tuned HuBERT large | IEMOCAP 4-class | ~80–83% |
| Acoustic + linguistic fusion | IEMOCAP 4-class | ~85–88% |

4-class = angry, happy, sad, neutral (most common benchmark setup)

Note: "random" baseline is 25%. Human agreement on emotion labels is ~80–85% — so we're approaching human-level performance on the 4 core emotions.

---

## Technical Challenges to Mention in an Interview

1. **Class imbalance**: Neutral is overrepresented in real speech. Use weighted cross-entropy loss or oversample minority classes.
2. **Speaker variability**: F0 range of a 6'4" man vs. a 5' woman is completely different — normalize features per-speaker (z-score by speaker baseline during a calibration phase).
3. **Cross-corpus generalization**: Models trained on acted speech (IEMOCAP, RAVDESS) often fail on natural conversational speech — fine-tune on MSP-Podcast or collect natural data.
4. **Valence vs. arousal**: Arousal (calm/excited) is predicted well from acoustics alone (~80%). Valence (positive/negative) requires linguistic context — this is where fusing Whisper transcript + BERT sentiment helps dramatically.
5. **Latency vs. accuracy tradeoff**: Longer audio windows → more context → better accuracy, but higher latency. Sweet spot is ~2-second rolling windows with 500ms update cadence.
6. **Multiparty conversations**: diarization (pyannote-audio) adds complexity but is essential for group settings like dinner, meetings.

---

## The "So What" — Why This Matters

- **93% of communication** is tonal/nonverbal (Mehrabian) — transcription alone is profoundly incomplete
- A deaf person reading "I'm fine" has zero signal whether the speaker is genuinely fine, passive-aggressively fine, or about to cry
- **Depression rates** among deaf adults are ~2x the hearing population — social isolation from missed emotional subtext is a documented contributing factor
- **15 million Americans** became deaf as adults and have a strong pre-existing sense of what tonal communication means to them
- No current product does this — Live Transcribe, Apple Live Captions, Otter.ai all output plain text with zero emotional annotation
