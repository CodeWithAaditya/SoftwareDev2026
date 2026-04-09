# SoundSight — Expo Go Mobile App Specification

## Project Summary

SoundSight is a React Native mobile application built in Expo Go for deaf and hard-of-hearing users. It runs entirely on-device with no backend. The app uses the phone's microphone to continuously analyze the acoustic environment and delivers four real-time outputs: live speech captions, environmental sound classification, speaker emotion via pitch tracking, and sound directionality using the phone's stereo microphones. All processing is on-device. All visuals update in real time.

---

## Important Expo Go Constraints

- No custom native modules — everything must work within Expo's managed workflow
- Use `expo-av` for microphone audio access and recording
- Use `expo-speech` for any text-to-speech output
- Use `react-native-reanimated` for smooth animations
- Use `expo-sensors` if accelerometer data is needed
- Canvas rendering: use `react-native-skia` (available in Expo SDK 47+) for all waveform and spectrogram drawing — this replaces the browser Canvas API
- Web Speech API does not exist in React Native — use `@react-native-voice/voice` for speech recognition
- All DSP (FFT, YIN, cross-correlation, MFCCs) must be implemented in pure JavaScript since you cannot load native C libraries in Expo Go managed workflow
- Target: iOS and Android

---

## Tech Stack

| Concern | Library |
|---|---|
| Framework | React Native via Expo SDK 50+ |
| Language | TypeScript (recommended) |
| Audio capture | `expo-av` — `Audio.Recording` for raw PCM samples |
| Speech recognition | `@react-native-voice/voice` |
| Graphics / canvas | `@shopify/react-native-skia` |
| Animations | `react-native-reanimated` |
| Navigation | `expo-router` with tab-based navigation |
| State management | React `useState` + `useRef` + `useContext` |
| DSP | Pure JS implementations of FFT, YIN, cross-correlation, MFCC |

---

## App Structure — Four Tabs

Use a bottom tab navigator with four screens. Each tab is one feature. All four tabs share a single audio processing engine running in the background.

```
app/
  _layout.tsx          (tab navigator setup)
  index.tsx            (tab 1: captions)
  classify.tsx         (tab 2: sound detection)
  emotion.tsx          (tab 3: pitch + emotion)
  direction.tsx        (tab 4: directionality)

hooks/
  useAudioEngine.ts    (shared audio capture + PCM buffer)
  useFFT.ts            (FFT implementation)
  useYIN.ts            (pitch tracking)
  useMFCC.ts           (mel filterbank + DCT)
  useCrossCorr.ts      (stereo cross-correlation)
  useSpeechRecog.ts    (voice recognition wrapper)

components/
  Waveform.tsx         (Skia waveform canvas)
  Spectrogram.tsx      (Skia scrolling spectrogram)
  MFCCHeatmap.tsx      (Skia MFCC heatmap)
  PitchGraph.tsx       (Skia pitch contour)
  Compass.tsx          (Skia directional compass)
  AlertBanner.tsx      (sound detection alert)
  MetricCard.tsx       (reusable stat card)
```

---

## Audio Engine — The Shared Core

This is the most important piece. All four features draw from one continuous audio buffer.

### Implementation using `expo-av`

- Call `Audio.Recording.createAsync()` with custom recording options:
  - `sampleRate: 44100`
  - `numberOfChannels: 2` (stereo — needed for directionality)
  - `bitRate: 128000`
  - `android: { extension: '.pcm', outputFormat: Audio.RECORDING_OPTION_ANDROID_OUTPUT_FORMAT_PCM_16BIT }`
  - `ios: { extension: '.pcm', audioQuality: Audio.RECORDING_OPTION_IOS_AUDIO_QUALITY_MAX, linearPCMBitDepth: 16, linearPCMIsFloat: false }`
- Use `recording.setOnRecordingStatusUpdate()` to receive audio status at 50ms intervals
- Every 100ms, read the latest audio chunk using `recording.getURI()` and `FileSystem.readAsStringAsync()` to get raw PCM bytes
- Parse the PCM bytes into a `Float32Array` normalized to -1.0 to 1.0
- Split into left and right channel by de-interleaving: `left[i] = pcm[2*i]`, `right[i] = pcm[2*i+1]`
- Store the last 4096 samples of each channel in a circular buffer using `useRef`
- Expose the buffer via a custom hook `useAudioEngine()` that all four feature hooks consume

---

## Tab 1: Live Captions

### Screen Layout

- Top 60% of screen: large caption display area, dark background, high-contrast white text at 28sp
- Interim (in-progress) words show in gray italic below the finalized line
- Bottom 40%: scrolling transcript log with timestamps, and the MFCC heatmap canvas

### Speech Recognition

- Initialize `@react-native-voice/voice`
- Call `Voice.start('en-US')` when mic is enabled
- `Voice.onSpeechPartialResults` → update interim caption display
- `Voice.onSpeechResults` → finalize caption, append to transcript log with `Date.now()` timestamp, increment word count
- Auto-restart on `Voice.onSpeechEnd` if app is still active
- Handle `Voice.onSpeechError` gracefully — restart after 500ms delay

### MFCC Heatmap (the unique visual layer)

Every 100ms, take the latest 2048 samples from the audio buffer and run the following pipeline:

**Step 1 — Hamming window:**
```
w[n] = 0.54 - 0.46 * cos(2π * n / (N - 1))
```

**Step 2 — FFT** via the Web Audio API analyser node (fftSize 2048)

**Step 3 — Power spectrum:**
```
P[k] = real[k]² + imag[k]²
```

**Step 4 — 26 triangular Mel filterbanks** spanning 0 to 8000 Hz:
- Convert Hz to Mel: `mel = 2595 * log10(1 + hz / 700)`
- Space 28 points linearly in Mel space, convert back to Hz, then to FFT bin indices
- Each filterbank is a triangle overlapping its neighbors

**Step 5 — Log energy per filter:**
```
energy[m] = log(sum(P[k] * filter_m[k]) + 1e-10)
```

**Step 6 — DCT to get 13 MFCC coefficients:**
```
c[n] = sum(energy[m] * cos(π * n * (m + 0.5) / 26))
```

**Skia rendering:** Scroll the heatmap left by 1px per frame, draw a new column on the right where each of the 13 rows is colored by coefficient value (blue = negative, black = zero, amber = positive). Label rows C1 through C13 on the left axis.

---

## Tab 2: Environmental Sound Classification

### Screen Layout

- Top: large animated alert banner showing the current detected sound with icon and color
- Middle: FFT spectrum canvas (Skia line chart) + scrolling spectrogram
- Bottom: event log list with timestamps, sound label, and confidence score

### Classification Implementation

Every animation frame, read the FFT magnitude array from the audio engine and compute five spectral features:

**1. Spectral centroid:**
```
centroid = sum(freq[k] * magnitude[k]) / sum(magnitude[k])
```

**2. Spectral rolloff:** find bin `k` where cumulative energy reaches 85% of total

**3. Band energy ratios** — each band as a fraction of total energy:

| Band | Frequency range |
|---|---|
| Sub-bass | 0–200 Hz |
| Bass | 200–600 Hz |
| Mid | 600–2000 Hz |
| High-mid | 2000–6000 Hz |
| High | 6000+ Hz |

**4. RMS energy:**
```
rms = sqrt(mean(magnitude²))
```

**5. Spectral flux:** difference in magnitude spectrum between current and previous frame

Build an 8-dimensional feature vector: `[centroid, rolloff, bass_ratio, mid_ratio, highmid_ratio, high_ratio, rms, flux]`

Store hardcoded reference fingerprint vectors for each class: `silence`, `speech`, `doorbell`, `fire_alarm`, `knock`, `dog_bark`, `phone_ring`

Classify using cosine similarity:
```
similarity = dot(a, b) / (|a| * |b|)
```

Pick highest similarity above threshold 0.72. Smooth classification over 5 consecutive frames before changing the label.

### Alert System

- Each sound class maps to a unique color and icon
- High-urgency detection (fire alarm): trigger `expo-haptics` with heavy impact, flash screen background using Reanimated `withSequence` + `withTiming`
- Standard detection: subtle haptic + color change on banner

### Skia Spectrogram

- Maintain an offscreen pixel buffer as a `Uint8ClampedArray` (width × height × 4 for RGBA)
- Every frame, shift all pixel data left by one column using `TypedArray.copyWithin()`
- Write new rightmost column by mapping each FFT bin to a heat color
- Convert buffer to a Skia `Image` using `Skia.Image.MakeFromEncoded()` and draw each frame
- Do **not** use individual `drawRect` calls per pixel per frame — too slow

---

## Tab 3: Pitch Tracking and Emotion Detection

### Screen Layout

- Top third: large emotion label with confidence percentage and icon
- Middle: scrolling pitch contour graph (5 seconds of history) in Skia
- Bottom: numeric readouts — current F0 in Hz, mean F0, pitch variance, slope

### YIN Algorithm Implementation

Every 50ms, take a 2048-sample frame from the left channel buffer.

**Step 1 — Difference function:**
```
d[τ] = sum((x[t] - x[t + τ])²)   for t = 0 to W/2, τ = 1 to W/2
```

**Step 2 — Cumulative mean normalized difference (CMNDF):**
```
d'[0] = 1
d'[τ] = d[τ] / ((1/τ) * sum(d[j]) for j = 1 to τ)
```

**Step 3 — Absolute threshold:** find smallest `τ` where `d'[τ] < 0.10`

**Step 4 — Parabolic interpolation** for sub-sample accuracy:
```
τ_precise = τ + (d'[τ-1] - d'[τ+1]) / (2 * (d'[τ-1] - 2*d'[τ] + d'[τ+1]))
```

**Step 5 — Convert to Hz:**
```
F0 = sampleRate / τ_precise
```

Valid range gate: 75–500 Hz. Outside this range = unvoiced frame. Store last 100 F0 values (5 seconds at 50ms intervals) in a circular buffer.

### Emotion Inference

Recompute over the 2-second window (last 40 F0 values) on every new sample:

- `mean_F0` = average of voiced frames only
- `std_F0` = standard deviation
- `slope` = linear regression slope using least squares: `slope = (n·ΣXY - ΣX·ΣY) / (n·ΣX² - (ΣX)²)`
- `jitter` = mean absolute difference between consecutive F0 values

Emotion classification rules:

| Condition | Label |
|---|---|
| `slope > 15 Hz/s` AND `std_F0 > 30` | Excited / Urgent |
| `slope < -15 Hz/s` AND `std_F0 < 20` | Calm / Concluding |
| `slope > 20 Hz/s` at end of utterance | Question |
| `jitter > 40` AND `std_F0 > 50` | Distressed |
| Otherwise | Neutral |

Confidence = how far the dominant feature exceeds its threshold, normalized to 0–100%.

### Pitch Contour Skia Graph

- Scrolling line connecting F0 values over time
- Color interpolated by pitch: 75 Hz = deep blue, 250 Hz = white, 500 Hz = amber
- Unvoiced frames = gap in the line
- Faint dashed reference lines at 120 Hz (typical male) and 210 Hz (typical female)
- Y axis labeled 75 Hz to 500 Hz

---

## Tab 4: Sound Directionality

### Screen Layout

- Center: large semicircular compass rendered in Skia
- Below compass: angle in degrees, lag in samples, confidence bar
- Bottom: plain-language label — "Sound detected X degrees to your left / right"
- Mono mic fallback: display a clear "stereo microphone required" message

### Cross-Correlation Implementation

Every 100ms, take 1024 samples from each channel buffer and compute:

**Normalized cross-correlation:**
```
xcorr[lag] = sum(L[t] * R[t + lag])   for lag = -512 to +512, t = 0 to 511
normalize:   divide by sqrt(sum(L²) * sum(R²))
```

Find `τ = argmax(xcorr)` — the lag in samples where left and right signals match best.

**Convert lag to angle:**
```
θ = arcsin(clamp(τ / sampleRate * 343 / 0.15, -1, 1)) * (180 / π)
```

Where 343 = speed of sound (m/s) and 0.15 = estimated mic spacing in meters (user-adjustable in settings).

Apply exponential moving average to smooth:
```
smoothed = 0.3 * θ + 0.7 * smoothed
```

Only update the displayed angle if confidence (peak xcorr value) > 0.3.

### Compass Skia Rendering

- Semicircle arc from -90° to +90°
- Tick marks and labels at -90° (Left), -45°, 0° (Front), 45°, 90° (Right)
- Animated needle: triangle rotating from center to arc at the computed angle
- Needle color: blue = left, white = center (within ±15°), amber = right
- Needle driven by Reanimated shared value with `withSpring` for smooth movement
- Pulse animation on needle tip when confidence is high

---

## Shared Audio Engine Hook — `useAudioEngine.ts`

All tabs import this hook. This is the heart of the app.

```typescript
export function useAudioEngine() {
  const leftBuffer = useRef<Float32Array>(new Float32Array(4096))
  const rightBuffer = useRef<Float32Array>(new Float32Array(4096))
  const isRecording = useRef(false)
  const recording = useRef<Audio.Recording | null>(null)

  const start = async () => {
    // request permissions, start recording, begin polling at 100ms intervals
  }

  const stop = async () => {
    // stop recording, clean up
  }

  const getBuffers = () => ({
    left: leftBuffer.current,
    right: rightBuffer.current,
  })

  return { start, stop, getBuffers, isRecording: isRecording.current }
}
```

All DSP hooks (`useFFT`, `useYIN`, `useMFCC`, `useCrossCorr`) call `getBuffers()` to access the latest audio data, run their computation, and return their result. Each runs on its own `setInterval` or `useAnimationFrame` at its own rate.

---

## Performance Notes

- FFT size: 2048 samples — at 44100 Hz this gives ~21 Hz frequency resolution per bin
- YIN runs every 50ms
- FFT classification, MFCC, and cross-correlation each run every 100ms
- All DSP is synchronous JS — keep each computation under 10ms or offload to a Web Worker via `react-native-worker-threads` if frame drops occur
- The Skia pixel buffer approach is the only viable path for a smooth scrolling spectrogram — do not use per-frame `drawRect` loops
- Test on a **physical device** — Expo Go simulator does not pass real microphone audio for DSP

---

## `app.json` Permissions

```json
{
  "expo": {
    "plugins": [
      [
        "expo-av",
        {
          "microphonePermission": "SoundSight needs your microphone to analyze your acoustic environment in real time."
        }
      ]
    ],
    "android": {
      "permissions": ["RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS"]
    }
  }
}
```

---

## Four Domains — The Judge Pitch

Each feature operates in a completely different mathematical domain:

| Feature | Algorithm | Domain |
|---|---|---|
| Speech captions + MFCC heatmap | Mel filterbanks + DCT | Cepstral domain |
| Environmental sound classification | STFT + cosine similarity | Frequency domain |
| Emotion detection | YIN pitch tracking | Time domain |
| Sound directionality | Stereo cross-correlation | Spatial domain |

No other student project will touch all four. The one-sentence pitch: *"SoundSight gives deaf users real-time awareness of not just what was said, but what environmental sounds occurred, how the speaker felt, and exactly where the sound came from — all on-device, in real time, on a single phone."*
