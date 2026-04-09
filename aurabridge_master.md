# AuraBridge
### Complete Acoustic Intelligence for the Deaf & Hard of Hearing
#### Master Product Document — Pitch, Architecture & Execution

---

## One-Line Pitch

> **AuraBridge gives deaf users two things no product on earth currently provides together: real-time awareness of what's happening around them, and the emotional truth behind what people are saying to them.**

---

## The Problem

Existing solutions attack hearing loss from one narrow angle:

| Product | What It Does | What It Misses |
|---|---|---|
| Hearing aids | Amplify sound | $5K+, medically gated, only helps partial loss |
| Live Transcribe / Apple Captions | Converts speech → plain text | Strips all emotion, tone, urgency — deaf people get the words, not the meaning |
| Vibrating smoke detectors | Detects one specific alarm | One device, one sound, not portable |
| SignAloud gloves | ASL → text | Communication in one direction only |

**No product simultaneously handles:**
1. The safety problem — "What environmental sounds am I missing right now?"
2. The connection problem — "What is this person actually feeling when they talk to me?"

These are not separate problems. They share the same root cause: **acoustic information is invisible to deaf users.** AuraBridge is a single platform that makes all of it visible.

---

## Market & Impact Statistics

### Population Scale
- **430 million people** worldwide have disabling hearing loss (WHO, 2023)
- **1 in 8 Americans** (13%, ~37.5M people) aged 12+ have bilateral hearing loss (NIDCD)
- **15 million Americans** became deaf or hard of hearing as adults — they have strong memory of what tonal, emotional speech feels like and feel its absence acutely
- **1.5 billion people** will have some degree of hearing loss by 2050 (WHO projection)

### The Safety Gap
- **70% of deaf adults** report feeling unsafe in public because they cannot hear environmental alerts (Deaf Professional Arts Network survey)
- **3x higher rate** of workplace accidents among deaf workers due to inability to hear auditory warnings (OSHA)
- Residential fires kill ~2,500 Americans annually — the majority of deaf fatalities occur at night when vibrating smoke detectors are not worn

### The Communication & Mental Health Gap
- **93% of communication** is delivered through tone, pace, and body language — not words (Mehrabian, UCLA)
- **Depression rates** among deaf adults are **2x higher** than the hearing population (Barnett & Franks, AJPH)
- **Social anxiety is 3–4x more prevalent** — researchers directly attribute this to the cognitive exhaustion of lipreading and the persistent sense of missing conversational subtext
- Deaf individuals earn **$10K–$15K less/year** than hearing peers, partly due to communication barriers in professional settings (NAD Economic Survey)
- Only **2% of U.S. deaf adults** are employed in STEM — a pipeline problem partly rooted in educational communication barriers

### The Market
- Global hearing aids market: **$9.4B** (2023), growing at 6.8% CAGR
- Assistive technology market (broader): **$26.2B** by 2028
- ADA Title III mandates "auxiliary aids" at places of public accommodation — creates a **B2B compliance-driven revenue path** independent of consumer adoption

---

## Unique Value Proposition

### What Makes AuraBridge Different

**1. Dual-mode acoustic intelligence in one app**
Nobody else combines ambient environment monitoring with conversational emotion analysis. These two features share the same underlying signal processing infrastructure — building them together is more efficient than building either alone, and creates a genuinely differentiated product.

**2. Emotion layer — a category that does not exist yet**
Live Transcribe, Otter.ai, Apple Live Captions, and every other transcription product outputs plain, emotionless text. AuraBridge is the first product to annotate *how* something was said, not just *what* was said. This is not an incremental improvement — it addresses a dimension of communication these products structurally ignore.

**3. Signal processing depth, not just ML wrapper**
AuraBridge is built on a full acoustic feature extraction stack (STFT, MFCC, LPC formant analysis, F0 pitch tracking, jitter/shimmer) — not just an API call to a speech service. This means it can be explained at the acoustic physics level, and the backend handles all heavy computation so the mobile app stays lightweight.

**4. No prescription, no hardware requirement, fully mobile**
Works with any smartphone running Expo. No audiologist visit, no $5,000 hearing aid, no specialized hardware required to access the core value. Optional wearable (haptic wristband) extends the experience but is not required.

**5. Privacy-respecting architecture**
All audio processing happens either on-device or on a user-controlled backend. No audio is stored permanently. The microphone is treated as a sensor, not a surveillance endpoint.

---

## System Architecture

AuraBridge runs two parallel pipelines on a single shared audio stream. The **Expo mobile app** handles audio capture and UI. The **Python backend** handles all heavy signal processing and ML inference. This split is a deliberate design decision — Expo lacks real-time DSP libraries, and Python's scientific stack (librosa, parselmouth, PyTorch) is unmatched for this domain.

```
┌──────────────────────────────────────────────────────────────────────┐
│                         EXPO MOBILE APP                              │
│                                                                      │
│  expo-av / expo-audio → PCM chunks → WebSocket stream               │
│                                                                      │
│  UI Layer:                                                           │
│  • Directional sound ring (always)                                   │
│  • Ambient alert badges (top)                                        │
│  • Center button → triggers Track B on press                        │
│  • Emoji emotion indicator (replaces button content when active)     │
│  • Color-coded transcript blurb (bottom, Track B active only)        │
└───────────────────────┬──────────────────────────────────────────────┘
                        │ WebSocket (binary PCM, 22.05kHz, 16-bit)
                        ▼
┌──────────────────────────────────────────────────────────────────────┐
│                      PYTHON FASTAPI BACKEND                          │
│                                                                      │
│  Shared: STFT / Mel Spectrogram computation on incoming audio        │
│                                                                      │
│         ┌─────────────────────┐   ┌──────────────────────────────┐  │
│         │  TRACK A            │   │  TRACK B                     │  │
│         │  Ambient Intel      │   │  Conversational Intel        │  │
│         │  (always running)   │   │  (activates on button press) │  │
│         │                     │   │                              │  │
│         │  YAMNet + LSTM      │   │  MFCC / LPC / F0 / Jitter   │  │
│         │  Sound classifier   │   │  HuBERT + BiLSTM emotion     │  │
│         │  Direction estimate │   │  faster-whisper ASR          │  │
│         │                     │   │  WhisperX forced alignment   │  │
│         │  → JSON: sound      │   │                              │  │
│         │    class, urgency,  │   │  → JSON: words + emotion     │  │
│         │    direction angle  │   │    labels, arousal, valence  │  │
│         └──────────┬──────────┘   └──────────────┬───────────────┘  │
└────────────────────┼─────────────────────────────┼──────────────────┘
                     │ WebSocket JSON responses     │
                     └──────────────┬──────────────┘
                                    ▼
                         Expo app renders UI updates
```

---

## Track A: Ambient Intelligence (Always Running)

### Purpose
Continuous background monitoring that alerts the user to environmentally significant sounds. Runs from the moment the app is open — it never stops.

### Audio Capture & Streaming
- **Expo app** records audio via `expo-av` in chunks (~500ms segments)
- Streams raw PCM over **WebSocket** to Python backend continuously
- Sample rate: **22.05 kHz** — captures all safety-critical sounds (fire alarms ~3.2 kHz fundamental + harmonics up to ~10 kHz) while being computationally practical
- Bit depth: 16-bit PCM

### Backend: STFT → Mel Spectrogram

1. Slice audio into **25ms frames, 10ms hop** with **Hann window**: `w[n] = 0.5(1 - cos(2πn/N))`
   - Hann taper prevents spectral leakage — frame boundaries would otherwise inject false frequency artifacts into the FFT
2. N-point FFT per frame: `X[k] = Σ x[n] * e^(-j2πkn/N)`, N=512 → 257 bins (0–11 kHz)
3. Magnitude squared → power spectrogram: `P[k] = |X[k]|²`
4. Apply **128-filter Mel filterbank**: `M(f) = 2595 * log10(1 + f/700)`
   - Perceptual weighting: dense filters at low freq (where discrimination matters most), coarse at high
5. Log-compress: `log_mel[m] = log(Σ P[k] * H_m[k])`
6. Result: **128-band log-Mel spectrogram per frame** → input to YAMNet

### Sound Classification: YAMNet + Fine-Tuned LSTM

**YAMNet** (Google, MobileNet backbone) pre-trained on **AudioSet** — 2 million YouTube clips across 521 audio classes. Baseline knowledge of fire alarms, sirens, doorbells, baby cries, dogs, and more is baked in.

**Fine-tuning strategy:**
- Freeze YAMNet MobileNet backbone
- Replace head with urgency-tiered class set:
  ```
  Safety-critical:  fire alarm, smoke detector, CO detector, siren,
                    glass breaking, gunshot, car horn, screeching brakes
  Social cues:      doorbell, knock on door, phone ringing, name called,
                    baby crying, dog barking, applause
  Home context:     microwave beep, oven timer, kettle, washing machine
  ```
- Fine-tune on **ESC-50** (2,000 clips, 50 classes) + **UrbanSound8K** (8,732 clips) + custom samples
- Add **BiLSTM layer** after YAMNet embeddings to capture temporal patterns — fire alarms pulse repeatedly, car horns are brief; temporal context is required to distinguish them

```
Log-Mel Spectrogram (128 × T frames)
        ↓
YAMNet MobileNet encoder (frozen) → 1024-dim embedding per frame
        ↓
Bidirectional LSTM (128 units) → captures cadence / pulse rhythm
        ↓
Attention pooling → single embedding per window
        ↓
Dense (256) → ReLU → Dropout(0.4)
        ↓
Dense (N_classes) → Softmax → class probabilities
        ↓
Urgency scorer: weighted sum by tier → single urgency float [0,1]
```

**Custom Sound Training:**
- User records 5–10 samples of a personal sound (their specific alarm, their pet)
- k-NN over YAMNet embeddings — no retraining, just nearest-neighbor lookup
- Stored locally; embeddings never leave the user's backend instance

### Sound Directionality Estimation

True spatial audio requires a microphone array. A single-mic phone can only approximate directionality. The approach:

**On phones with stereo/dual mics (most modern devices):**
- Record both mic channels (top + bottom of phone)
- Compute **Inter-channel Time Difference (ITD)**: `Δt = argmax(cross-correlation(ch1, ch2))`
- Compute **Inter-channel Level Difference (ILD)**: `ΔL = 20*log10(RMS_ch1 / RMS_ch2)`
- Map ITD + ILD → estimated direction angle (front/back ambiguity resolved by phone orientation via accelerometer)

**On single-mic phones:**
- Use **RMS energy envelope per frame** to drive ring pulse intensity — louder = bigger ring pulse
- Sound class confidence + intensity together show "which direction relative sounds are from" as a visual cue even without true 3D localization
- Frontend renders the ring as an animated pulse whose intensity and sector angle are driven by the backend's direction estimate JSON field (`"direction_deg": 45, "confidence": 0.7`)

### Haptic Encoding

| Sound | Pattern | Reason |
|---|---|---|
| Fire alarm | Rapid repeating high-freq buzz | Mirrors alarm pulse cadence |
| CO detector | 4 short pulses + pause + repeat | Mirrors CO beep pattern |
| Siren | Slow rising/falling intensity wave | Mirrors siren waveform shape |
| Doorbell | 2 clean pulses | Conventional |
| Baby crying | Slow rhythmic pulse, moderate intensity | Calm urgency |
| Name called | 3 ascending pulses | "Hey" signal |
| Glass breaking | Single sharp strong burst | Startle |
| Dog bark | Short double burst | Natural rhythm |
| Phone ringing | Alternating double buzz + pause | Phone convention |

Phone vibration is the primary delivery channel. Optional BLE haptic wristband (ESP32 + LRA motor) for higher-awareness use cases.

---

## Track B: Conversational Intelligence (Button-Triggered)

### Purpose
When the user is in a face-to-face conversation, they press the center button to activate Track B. The backend begins extracting the full emotional and tonal layer of incoming speech and attaches it to a live transcript — giving deaf users the acoustic subtext that hearing people receive automatically.

**Track B is user-initiated, not automatic.** This is an intentional design choice:
- Preserves battery (HuBERT inference is expensive)
- Gives the user deliberate control over when the feature is active
- Avoids false-positive emotion labels from ambient speech (TV, radio, overheard conversations)

### Activation Flow
1. User presses center button → app sends `{"action": "start_track_b"}` over WebSocket
2. Backend opens Track B processing pipeline on the shared audio stream
3. Center button content switches from icon to live emotion emoji
4. Color-coded transcript appears at the bottom of the screen
5. User presses center button again → `{"action": "stop_track_b"}` → backend closes pipeline → app navigates to debrief screen

### Audio Spec for Track B
- Shared 22.05 kHz stream from Track A is **downsampled to 16 kHz** on the backend
- 16 kHz is sufficient for all speech features (voice fundamentals 85–255 Hz, formants up to ~4 kHz)
- **Pre-emphasis filter**: `y[n] = x[n] - 0.97 * x[n-1]` — boosts high-frequency formants that are naturally attenuated, improving formant estimation accuracy
- No VAD — the button press is the gate. If the user presses the button, we process everything.

### Stage B1: STFT — Foundation

The shared STFT computation (already running for Track A) is reused. For Track B, the 16 kHz downsampled stream gets its own STFT pass with speech-tuned parameters:

1. **Frame + Window**: 25ms frames, 10ms hop. Hann window `w[n] = 0.5(1 - cos(2πn/N))`
2. **FFT**: N=400 (25ms × 16kHz) → 201 frequency bins (0–8 kHz): `X[k] = Σ x[n] * e^(-j2πkn/N)`
3. **Magnitude spectrogram**: `|X[k]|`

Why emotion lives in the spectrum:
- **Anger**: elevated energy 2–4 kHz, higher RMS, faster spectral flux
- **Sadness**: reduced high-freq energy, lower F0, slower flux, narrower spread
- **Excitement**: rapidly shifting spectrum, broad harmonic spread, high F0 variability
- **Fear**: irregular F0, elevated spectral flatness, breathiness

### Stage B2: MFCC Extraction

MFCCs compress the full spectral envelope into a compact perceptually-weighted vector.

1. Apply 40-filter Mel filterbank to magnitude spectrogram: `M(f) = 2595 * log10(1 + f/700)`
2. Log-compress each filter energy (mimics loudness perception)
3. DCT → decorrelate filterbank outputs, keep first 13 coefficients
4. Compute Δ and ΔΔ over time — captures spectral dynamics (change), not just static shape

**Output**: 13 MFCCs + 13Δ + 13ΔΔ = **39 values per frame**

MFCCs encode the vocal tract shape — jaw position, tongue placement, lip rounding — all of which shift measurably with emotional state.

### Stage B3: F0 Pitch Tracking

F0 is the single strongest acoustic correlate of emotion.

**Primary: CREPE** (CNN Real-time Pitch Estimation)
- CNN trained end-to-end on raw audio to predict pitch
- More robust than autocorrelation methods in expressive/emotional speech where pitch trajectory is complex
- Output: F0 in Hz per frame + voicing confidence score

**Fallback: YIN Algorithm**
- Difference function: `d(τ) = Σ(x[t] - x[t+τ])²`
- Cumulative mean normalization to eliminate octave errors
- Threshold at `d'(τ*) < 0.1` → F0 = 1/τ*

**Per-utterance F0 statistics:**
| Feature | Emotional Meaning |
|---|---|
| Mean F0 | Baseline arousal level |
| F0 standard deviation | Expressiveness / emotional intensity |
| F0 range (max − min) | Wider = stronger emotion |
| F0 slope (linear fit) | Rising = question/surprise; falling = statement/sadness |
| F0 jitter | Cycle-to-cycle irregularity — fear, crying, nervousness |
| Speaking rate | Syllables/sec from voiced onset/offset transitions |

### Stage B4: Formant Analysis via LPC

Formants are the resonant frequencies of the vocal tract — they shift based on jaw height, tongue position, and lip rounding, all of which change with emotional state.

**Method: Linear Predictive Coding (LPC)**
- Model vocal tract as all-pole filter: `ŝ[n] = -Σ a_k * s[n-k]`, order p=12
- Solve for `a_k` minimizing prediction error → smooth LPC spectral envelope
- Peaks of LPC envelope = formants F1, F2, F3

| Formant | Range | Physical Source | Emotional Signal |
|---|---|---|---|
| F1 | 250–800 Hz | Jaw height / mouth opening | Fear/surprise → jaw drops → higher F1 |
| F2 | 700–2500 Hz | Tongue front-back | Tension → forward tongue → raised F2 |
| F3 | 2000–3500 Hz | Lip/larynx position | Vocal strain markers |
| Vowel space area (F1×F2) | — | Combined jaw + tongue | Larger area = higher arousal — robust cross-speaker marker |

**Library**: `parselmouth` (Python Praat wrapper) — gold standard in acoustic phonetics

### Stage B5: Spectral Statistics

Computed directly on the FFT magnitude spectrum each frame:

| Feature | Formula | Emotional Meaning |
|---|---|---|
| Spectral Centroid | `Σ(f * \|X(f)\|) / Σ\|X(f)\|` | "Brightness" — high in excitement/anger |
| Spectral Flux | `Σ(\|X_t(f)\| - \|X_{t-1}(f)\|)²` | Rate of change — high in agitated speech |
| Spectral Rolloff | Freq below which 85% energy lies | Higher = more high-freq content = arousal |
| Spectral Flatness | `geomean / aritmean` of `\|X\|` | Near 1 = breathy/fearful; near 0 = tonal/calm |
| Zero Crossing Rate | Sign changes per frame | Breathiness / consonant density |
| RMS Energy | `√(Σ x[n]² / N)` | Loudness — anger/excitement = high |

### Stage B6: Jitter & Shimmer

Clinical micro-variability measures from per-cycle analysis of the waveform:

- **Jitter** (period variability): `J = (1/(N-1)) * Σ|T_i - T_{i+1}| / T_mean`
  - High jitter → irregular vocal fold vibration → nervousness, fear, crying
- **Shimmer** (amplitude variability): same formula over cycle amplitudes
  - High shimmer → reduced breath support → sadness, exhaustion

Both via `parselmouth.praat.call()`.

### Full Feature Vector

```
MFCCs (×13) + Δ-MFCCs (×13) + ΔΔ-MFCCs (×13)  = 39 dims
F0 statistics (mean, std, min, max, range, slope) =  6 dims
Formants F1, F2, F3 (mean + std each)            =  6 dims
Spectral features (centroid, flux, rolloff, etc.) =  6 dims
Jitter, Shimmer (global + local)                  =  4 dims
RMS energy (mean, std, max)                       =  3 dims
Speaking rate, pause duration                     =  2 dims
──────────────────────────────────────────────────────────
Total:                                            ~66 dims per utterance window
```

### Stage B7: Emotion Classification Model

#### Architecture: Hybrid Fusion (Recommended)

Fuses pre-trained HuBERT representations with hand-crafted acoustic features — combining raw learned power with interpretability:

```
Raw audio (16kHz)                  66-dim feature vector
        ↓                                  ↓
HuBERT encoder                  BiLSTM (2L × 128 units)
(freeze, fine-tune top 3 layers) + Attention pooling
        ↓                                  ↓
Mean pool → 1024-dim embedding    128-dim interpretable vec
        └────────────┬─────────────────────┘
                     ↓
            Concatenate → 1152-dim
                     ↓
            Dense (512) → ReLU → Dropout(0.3)
                     ↓
       ┌─────────────┴──────────────┐
       ↓                            ↓
Dense(6) → Softmax            Dense(2) → Tanh
[angry, happy, sad,           (arousal, valence)
 fearful, excited, neutral]   continuous scores
```

**Why HuBERT?** Self-supervised pre-training on 960h LibriSpeech captures rich speech representations without labels. Fine-tuning on IEMOCAP achieves ~80–83% 4-class accuracy. The BiLSTM branch on hand-crafted features adds interpretability — you can show which acoustic features drove each prediction.

**Why hybrid?**
- HuBERT captures spectrotemporal patterns learned from massive data
- Acoustic branch captures clinically validated features (jitter, formants) that HuBERT may not have explicitly encoded

#### Valence Enhancement via NLP Fusion

Arousal (calm/excited) is robustly predicted from acoustics alone (~80%). Valence (positive/negative) is weakly predicted from acoustics (~58%) — it requires knowing what was said, not just how.

```
Acoustic valence score  +  BERT sentiment on transcript (GoEmotions fine-tune)
                      ↓
         Weighted ensemble → final valence score
```

Combined acoustic + NLP valence accuracy: **~72–76%** vs 58% acoustics-only.

#### Training Datasets

| Dataset | Size | Notes |
|---|---|---|
| **IEMOCAP** | 12h, 10,039 utterances | Primary benchmark — acted dyadic speech |
| **RAVDESS** | 2,452 clips, 8 emotions | High quality, good for pre-training |
| **MSP-Podcast** | 100K+ utterances | Naturalistic — critical for real-world generalization |
| **CREMA-D** | 7,442 clips, 6 emotions, 91 actors | Diverse speaker demographics |

Fine-tune on MSP-Podcast for real-world performance — acted speech datasets (IEMOCAP, RAVDESS) produce models that fail on natural conversational speech.

#### Real-Time Streaming Inference

- Run inference every **500ms** on a **2-second rolling window**
- Exponential smoothing: `p_smooth[t] = 0.3 * p[t] + 0.7 * p_smooth[t-1]`
- Prevents jarring label flips while responding to genuine emotion shifts within ~1–2 seconds
- Backend emits emotion JSON every 500ms; Expo app updates UI on receipt

### Stage B8: ASR — Parallel Speech-to-Text

Runs in a separate Python thread simultaneously with feature extraction.

- **faster-whisper** (CTranslate2 backend, 4× faster than original Whisper)
- Model: `Whisper Large-v3` — ~3% WER on English, 99 languages
- Use `RealtimeSTT` library for chunk buffering + partial transcript streaming
- Words emitted when confidence > 0.85

### Stage B9: Emotion-Word Alignment

Emotion is computed per audio frame; display is per word. We need to stamp each word with the emotion active when it was spoken.

**WhisperX forced alignment:**
- Runs Whisper + phoneme-level forced alignment via `wav2align`
- Output: `[{"word": "we", "start": 0.42, "end": 0.58}, {"word": "need", "start": 0.60, "end": 0.82}]`
- Look up emotion at midpoint of each word's timestamp → attach
- Final: `[{"word": "need", "emotion": "angry", "arousal": 0.82, "valence": -0.6, "confidence": 0.91}]`
- Emitted to Expo app as JSON over WebSocket → renders colored word in transcript

---

## UI Design — Expo App

### Philosophy
Simplicity over complexity. One screen, everything visible at a glance. No nested menus, no dashboards to navigate during an active interaction. The UI has three states: **idle**, **conversation active**, and **debrief**.

---

### Main Screen — Idle State

```
┌─────────────────────────────────────────────────┐
│  ⓘ                                    [AuraBridge]   │  ← info button top-left
│                                                  │
│  ┌────────────────────────────────────────────┐  │
│  │  🔴 FIRE ALARM  •  🔔 DOORBELL            │  │  ← ambient alert badges (top)
│  └────────────────────────────────────────────┘  │    appear/disappear as detected
│                                                  │
│                                                  │
│              ╭─── ·  ·  ·  ───╮                 │
│           ·                       ·              │
│         ·    ╭───────────────╮    ·              │  ← directional ring (always animated)
│        ·     │               │     ·             │    pulses + sectors light up based
│         ·    │  [ TAP TO    ]│    ·              │    on sound energy/direction
│          ·   │  [  START   ] │   ·               │
│         ·    │  [ CONVO   ] │    ·              │  ← center button (idle)
│         ·    ╰───────────────╯    ·              │
│           ·                       ·              │
│              ╰─── ·  ·  ·  ───╯                 │
│                                                  │
│                                                  │
│                                                  │
│  ┌────────────────────────────────────────────┐  │
│  │  (empty — transcript appears here when     │  │  ← transcript zone (bottom)
│  │   conversation mode is active)             │  │
│  └────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

---

### Main Screen — Conversation Active State

```
┌─────────────────────────────────────────────────┐
│  ⓘ                                    [AuraBridge]   │
│                                                  │
│  ┌────────────────────────────────────────────┐  │
│  │  🔴 FIRE ALARM                            │  │  ← ambient alerts still visible
│  └────────────────────────────────────────────┘  │
│                                                  │
│              ╭─── ·  ·  ·  ───╮                 │
│           ·          ↑          ·                │  ← ring lights up directionally
│         ·    ╭───────────────╮    ·              │    (sector at ~12 o'clock = sound
│        ·     │               │     ·             │     coming from in front of user)
│         ·    │      😤       │    ·              │
│          ·   │               │   ·               │  ← emoji in center = live emotion
│         ·    │ (tap to stop) │    ·              │    updates every 500ms (smoothed)
│         ·    ╰───────────────╯    ·              │
│           ·                       ·              │
│              ╰─── ·  ·  ·  ───╯                 │
│                                                  │
│  ┌────────────────────────────────────────────┐  │
│  │ "we  need  to  talk  about  this  now"     │  │  ← color-coded transcript (bottom)
│  │                                            │  │    scrolls up as new words arrive
│  └────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

**Center button during active conversation:**
- Label disappears, replaced by a large **emotion emoji** that updates every 500ms
- Emoji set:
  ```
  angry     →  😤  or  😡
  happy     →  😊  or  😄
  sad       →  😔
  fearful   →  😰
  excited   →  🤩
  neutral   →  😐
  surprised →  😮
  ```
- Tap to stop conversation → navigates to Debrief screen

**Directional Ring:**
- SVG ring rendered in Expo using `react-native-svg`
- Divided into 12 sectors (like a clock face)
- Backend sends `{"direction_deg": 45, "energy": 0.74}` on each Track A inference
- Active sector lights up proportional to energy — brighter = louder or closer
- On single-mic phones: all sectors pulse uniformly but amplitude tracks sound energy (honest fallback, still informative)
- Ring color shifts with sound urgency: green (ambient/contextual) → yellow (social cue) → red (safety critical)

**Color-Coded Transcript (bottom blurb):**
- Horizontally scrolling word flow, newest words appended right
- Each word styled by its emotion label:
  ```
  angry     →  #E53935 (red) + bold
  happy     →  #FFB300 (amber)
  sad       →  #5C6BC0 (indigo) + italic
  fearful   →  #8E24AA (purple) + light weight
  excited   →  #FB8C00 (deep orange) + bold
  neutral   →  #757575 (grey)
  surprised →  #00897B (teal) + bold
  ```
- Word opacity = emotion confidence (0.95 confidence = full saturation; 0.51 = light tint)
- Fixed height blurb — shows last ~3 lines of transcript at all times, auto-scrolls

**Ambient Alerts (top strip):**
- Badge cards appear when Track A detects an event: `[icon] [label]`
- Auto-dismiss after 5 seconds unless the sound is still active
- Safety-critical alerts pulse red and do not auto-dismiss
- Appear regardless of whether Track B is active — ambient monitoring never pauses

---

### Debrief Screen

Shown automatically when the user taps the center button to end a conversation.

```
┌─────────────────────────────────────────────────┐
│  ←  Conversation Debrief                         │
│─────────────────────────────────────────────────│
│                                                  │
│  Duration: 4m 32s                                │
│                                                  │
│  Dominant emotion:  😤 Angry  (38%)              │
│  Secondary:         😐 Neutral (31%)             │
│                     😊 Happy  (19%)              │
│                     😔 Sad    (12%)              │
│                                                  │
│  ─────────────────────────────────────────────  │
│  Emotion over time:                              │
│                                                  │
│  😐 ──────╮                                      │
│  😤        ╰────────╮    ╭──╮                    │  ← simple text/bar-based
│  😊                  ╰──╯   ╰──────              │    emotion timeline
│  😔                                              │    (no 2D matrix/dot)
│  0:00     1:00     2:00     3:00     4:32        │
│                                                  │
│  ─────────────────────────────────────────────  │
│  Full Transcript:                                │
│  "we need to talk about this now i think that    │
│   we should probably discuss what happened       │
│   yesterday before things get worse..."          │
│  (color-coded, same scheme as live view)         │
│                                                  │
│  ─────────────────────────────────────────────  │
│             [ Save ]    [ Discard ]              │
└─────────────────────────────────────────────────┘
```

- Emotion timeline: simple segmented bar (colored horizontal segments per emotion, proportional to duration) — no 2D dot, no matrix, no complex chart
- Dominant emotion summary in plain language at top
- Full color-coded transcript in a scrollable area below
- Save exports a plain text file with transcript + emotion annotations

---

### Info Screen (ⓘ Button)

Tapping the info button (top-left) opens a modal overlay:

```
┌─────────────────────────────────────────────────┐
│  AuraBridge — How It Works                  ✕   │
│─────────────────────────────────────────────────│
│                                                  │
│  COLOR GUIDE (speech emotion)                    │
│  ──────────────────────────────────────────────  │
│  🔴  Angry    —  tense, frustrated, hostile      │
│  🟡  Happy    —  warm, positive, cheerful        │
│  🔵  Sad      —  low energy, dejected            │
│  🟣  Fearful  —  nervous, anxious, uncertain     │
│  🟠  Excited  —  high energy, enthusiastic       │
│  ⚫  Neutral  —  no strong emotion detected      │
│  🟢  Surprised — unexpected, startled            │
│                                                  │
│  Word fades = model is less certain              │
│  Word is bold/full color = model is confident    │
│                                                  │
│  AMBIENT RING                                    │
│  ──────────────────────────────────────────────  │
│  Green ring  = quiet / normal sounds             │
│  Yellow ring = someone at the door, phone, etc   │
│  Red ring    = safety alert (alarm, siren, etc)  │
│  Lit sector  = approximate sound direction       │
│                                                  │
│  HOW TO USE                                      │
│  ──────────────────────────────────────────────  │
│  1. Keep the app open — ambient monitoring       │
│     is always running in the background          │
│  2. When entering a conversation, tap the        │
│     center button to start listening             │
│  3. Read the colored words at the bottom to      │
│     follow both content and emotion              │
│  4. Tap the button again to end — a summary      │
│     of the conversation will appear              │
│                                                  │
└─────────────────────────────────────────────────┘
```

---

## Resolved Architecture Decisions

| Decision | Reasoning |
|---|---|
| **Expo + Python backend** | Expo lacks real-time DSP libraries (no librosa, no parselmouth, no PyTorch). All audio processing lives in Python where the full scientific stack is available. Expo handles audio capture, WebSocket streaming, and UI. |
| **No VAD — button trigger for Track B** | Gives user explicit control. Saves battery (HuBERT is expensive). Avoids false emotion labels from ambient/overheard speech. Simpler architecture. |
| **22.05 kHz shared capture, 16 kHz for Track B** | 22.05 kHz captures all safety-critical sound harmonics. Downsampling to 16 kHz for Track B reduces Speech ML compute by ~2× with no accuracy loss (speech tops out at ~8 kHz). |
| **No 2D circumplex dot** | Replaced with single emotion emoji in the center button — conveys the same information more intuitively and fits the minimal UI philosophy. Arousal is implicit in which emoji is shown. |
| **Simple timeline in debrief, not 2D matrix** | Segmented color bar timeline is scannable in 2 seconds and tells the story of the conversation linearly. 2D matrix requires learning before it conveys anything. |
| **Track A always running, Track B button-gated** | Track A (YAMNet CNN) is lightweight enough to run continuously. Track B (HuBERT + BiLSTM + Whisper) is too compute-heavy for continuous background use — button trigger is the right gate. |
| **Directional ring as approximation on single-mic phones** | True spatial audio requires mic array. On single-mic devices, the ring pulses with sound energy/urgency rather than true direction. Honest about limitations while still adding informational value. |

---

## Full Technology Stack

### Frontend — Expo (React Native)

| Component | Library | Notes |
|---|---|---|
| Audio capture + streaming | `expo-av` or `expo-audio` | Record PCM, stream chunks via WebSocket |
| WebSocket client | `react-native` built-in `WebSocket` | Binary PCM streaming to Python backend |
| Directional ring animation | `react-native-svg` | SVG sector arc, animated with `Animated` API |
| Ambient alert badges | Custom `Animated.View` components | Slide-in/out on Track A events |
| Transcript word rendering | `Text` with per-word `style` props | Color + weight per emotion label |
| Debrief timeline | `react-native-svg` horizontal bar | Colored segments proportional to emotion duration |
| Navigation | `expo-router` or `react-navigation` | Main screen ↔ Debrief screen |
| Haptics | `expo-haptics` | Trigger distinct patterns on sound alerts |
| Phone orientation (directionality) | `expo-sensors` (`DeviceMotion`) | Orient the ring relative to phone facing direction |

### Backend — Python (FastAPI)

| Component | Library | Notes |
|---|---|---|
| API server + WebSocket | `FastAPI` + `websockets` | Handles concurrent audio streams |
| Audio decoding | `numpy`, `soundfile` | Parse incoming PCM bytes |
| FFT / STFT | `librosa` | `librosa.stft()`, Hann window, configurable hop |
| Mel spectrogram | `librosa.feature.melspectrogram()` | 128 bands, for YAMNet input |
| MFCC extraction | `librosa.feature.mfcc()` | 13 coefficients + Δ + ΔΔ |
| Pitch tracking (F0) | `crepe` | CNN-based, most accurate on emotional speech |
| Formant / LPC analysis | `parselmouth` (Praat wrapper) | Gold standard — F1/F2/F3, jitter, shimmer |
| Noise reduction | `noisereduce` | Spectral subtraction |
| Sound classification | `tensorflow-hub` (YAMNet) + fine-tune | `google/yamnet` pretrained backbone |
| Temporal context | `torch` BiLSTM | Captures alarm cadence / bark rhythm |
| Emotion model (backbone) | `facebook/hubert-large-ls960-ft` | HuggingFace `transformers` |
| Emotion training | `PyTorch` + HuggingFace `Trainer` | IEMOCAP + MSP-Podcast |
| NLP sentiment fusion | `bert-base-uncased` fine-tuned GoEmotions | Improves valence accuracy |
| Speaker diarization | `pyannote-audio` | Optional, for multi-speaker debrief |
| ASR | `faster-whisper` (CTranslate2) | 4× faster than original, GPU if available |
| Forced alignment | `whisperX` | Word-level timestamps → emotion stamping |
| Real-time ASR streaming | `RealtimeSTT` | Handles chunking + partial output |

### Deployment

| Target | Option |
|---|---|
| Local dev | Python backend on laptop, Expo app connects via LAN WebSocket |
| Demo / pitch | Render.com or Railway free tier — FastAPI backend, public WebSocket URL |
| Production | AWS EC2 (GPU instance for HuBERT), Expo EAS Build for app stores |

---

## Accuracy Benchmarks

### Emotion Classification (Track B)
| Approach | Dataset | 4-Class Accuracy |
|---|---|---|
| Hand-crafted + SVM (baseline) | IEMOCAP | ~60–65% |
| Hand-crafted + BiLSTM | IEMOCAP | ~65–70% |
| Fine-tuned wav2vec 2.0 base | IEMOCAP | ~75–78% |
| Fine-tuned HuBERT large | IEMOCAP | ~80–83% |
| Hybrid fusion (HuBERT + features) | IEMOCAP | ~83–86% |
| + NLP valence fusion | IEMOCAP + GoEmotions | ~85–88% |
| Human inter-annotator agreement | IEMOCAP | ~80–85% |

4-class = angry, happy, sad, neutral. Random baseline = 25%.

### Sound Classification (Track A)
| Approach | Dataset | Accuracy |
|---|---|---|
| YAMNet zero-shot | ESC-50 | ~70–75% |
| YAMNet + fine-tune | ESC-50 + UrbanSound8K | ~88–93% |
| + BiLSTM temporal context | Custom alarm dataset | ~92–96% on safety sounds |

### System Latency Targets
| Component | Target | Why |
|---|---|---|
| Sound alert (Track A) | < 150ms | Safety-critical (includes WebSocket round-trip) |
| Emotion update (Track B) | < 400ms | Perceptible as "live" — includes backend + WebSocket |
| ASR word emission | < 600ms per chunk | Readable real-time feel with network overhead |
| Ring animation update | < 100ms | Visual feedback must feel immediate |

---

## Key Technical Challenges & How We Handle Them

**1. Class imbalance in emotion data**
Neutral speech dominates real-world conversations. Models collapse to predicting neutral constantly.
→ Weighted cross-entropy loss (weight ∝ 1/class_frequency). Augment minority classes: pitch shift ±2 semitones, time stretch ×0.9–1.1, add background noise at various SNR levels.

**2. Speaker variability**
A calm high-pitched speaker has higher mean F0 than an excited low-pitched speaker. Raw features are not speaker-normalized.
→ On first use: 30-second calibration phase ("say a few sentences in a relaxed tone"). Z-score normalize all per-speaker features against this baseline. New/unknown speakers fall back to dataset-global normalization.

**3. Valence is hard from acoustics alone**
Arousal (~80% accuracy from acoustics). Valence (~58% acoustics-only).
→ NLP fusion: BERT on GoEmotions fine-tune applied to Whisper transcript. Acoustic + linguistic ensemble → ~72–76% valence accuracy.

**4. Track A false positives (TV, radio in background)**
A television playing a siren scene would trigger a false alert.
→ Require confidence > 0.85 AND sustained detection for > 300ms before emitting alert. User-adjustable sensitivity per sound class.

**5. WebSocket latency on lossy networks**
Mobile networks introduce jitter that delays audio chunks, creating stale emotion labels.
→ Timestamp every audio chunk at capture. Backend discards chunks older than 2 seconds. Rolling window always computed over the most recent available audio regardless of delivery gaps.

**6. HuBERT compute cost on backend**
HuBERT large inference is expensive (~300ms on CPU for 2-second clip).
→ Use HuBERT base on CPU (faster). Offer GPU deployment path for production. Button-trigger (not continuous) already limits the compute to when the user actually needs it.

**7. Multi-speaker conversations**
Two overlapping voices confuse both ASR and emotion model.
→ `pyannote-audio` speaker diarization segments audio by speaker before routing to Track B. Each speaker gets an independent emotion trace shown in the debrief (labeled Speaker 1 / Speaker 2).

---

## Interview Pitch Script

### 30-Second Hook
> "There are 430 million deaf and hard-of-hearing people in the world. The best tools we've given them convert speech to plain text — but strip out everything that actually conveys meaning: tone, urgency, emotion. At the same time, 70% of deaf adults say they feel unsafe in public because they can't hear what's happening around them. AuraBridge solves both in one app. It's a complete acoustic intelligence layer — always watching the environment, and when you need it, decoding the emotional truth behind the words being said to you."

### Technical Depth Hook
> "The core insight is that both problems share the same infrastructure: STFT-based spectral decomposition. We stream PCM audio from the Expo app over WebSocket to a Python backend, compute a shared STFT, then branch into two pipelines. Track A runs a fine-tuned YAMNet CNN with a BiLSTM temporal layer for sound classification at under 150ms. Track B — triggered by a button press — extracts a 66-dimensional acoustic feature vector: MFCCs, F0 via CREPE, LPC formants, spectral flux, jitter and shimmer — and feeds it into a HuBERT plus BiLSTM hybrid trained on IEMOCAP. WhisperX forced alignment stamps each word in the transcript with its emotion label at the moment it was spoken. The result is a live color-coded transcript where the words and the feeling behind them are inseparable."

### The "Why Now" Angle
> "Three things converged to make this buildable: faster-whisper brought real-time ASR to commodity hardware; HuBERT made high-accuracy speech emotion achievable with fine-tuning on a few thousand examples; and WhisperX gave us word-level timestamps to tie the two together. Two years ago you couldn't run this pipeline fast enough to feel live. Now you can."

---

## Business Model

**B2C — Mobile App (Expo → App Store / Play Store)**
- Free: ambient sound alerts + plain transcript
- Premium ($9.99/month): emotion layer, conversation debrief, custom sound training, multi-speaker diarization

**B2B — Enterprise / Institutional**
- Workplace accessibility packages for HR/compliance teams
- Healthcare: emotion-annotated transcripts for therapy sessions with deaf patients
- Education: classroom ambient alerts + lecture transcription for deaf students

**B2B — ADA Compliance**
- ADA Title III requires concert venues and public spaces to provide "auxiliary aids"
- AuraBridge SDK licensed to venue apps satisfies this requirement
- Opens a revenue stream that doesn't depend on consumer adoption scale

---

## Competitive Landscape

| Competitor | What They Do | What They Miss |
|---|---|---|
| Google Live Transcribe | Real-time transcription | No emotion, no ambient alerts, requires internet |
| Apple Live Captions | System-level captions | Plain text only, no safety alerting |
| Otter.ai | Meeting transcription | Not real-time, no emotion, not for deaf use |
| Sorenson | Video relay services | Requires interpreter, expensive, not autonomous |
| Starkey Hearing Aids | Premium hearing aids | $3K–7K, requires audiologist, partial loss only |
| **No existing product** | **Emotion layer on transcription** | **Category does not exist. We own it.** |
