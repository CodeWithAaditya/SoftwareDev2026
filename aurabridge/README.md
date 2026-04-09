# AuraBridge

Complete acoustic intelligence for the Deaf & Hard of Hearing.

**Track A** — Ambient sound detection (always-on): fire alarms, doorbells, sirens, dogs, and more. Visualized as a directional pulse ring.  
**Track B** — Conversational emotion layer (button-triggered): real-time emotion-annotated speech-to-text.

---

## Project Structure

```
aurabridge/
├── app/          Expo (React Native) mobile app
└── backend/      Python FastAPI WebSocket server
```

---

## Backend Setup

```bash
cd backend

# Create virtual environment
python3 -m venv venv
source venv/bin/activate       # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Start the server
python main.py
# Server runs on ws://localhost:8000/ws
```

**Model loading notes:**
- **faster-whisper** (`base` model) downloads ~150MB on first run to `~/.cache/huggingface/`
- **YAMNet** downloads ~13MB from TF Hub on first run
- **HuBERT emotion** (`superb/hubert-large-superb-er`) downloads ~1.3GB — optional, the backend works without it using acoustic heuristics
- If any model fails to load, the system degrades gracefully to heuristic mode

**Minimum viable setup (fast start):**
```bash
pip install fastapi uvicorn websockets numpy librosa faster-whisper
python main.py
```
This gives you ASR + heuristic emotion + heuristic sound classification with no large model downloads.

---

## App Setup

```bash
cd app

npm install

# For Expo Go on your phone:
npx expo start

# Scan the QR code with Expo Go (iOS/Android)
```

**Configure backend URL:**  
Edit `hooks/useAuraBridge.ts` line 1 — change `BACKEND_URL` to your backend's address.

For local development where phone and laptop are on the same WiFi:
```ts
const BACKEND_URL = 'ws://192.168.1.XXX:8000/ws';  // your laptop's LAN IP
```

Get your LAN IP with `ipconfig` (Windows) or `ifconfig` / `ip addr` (Mac/Linux).

---

## How It Works

1. App opens → audio recording starts immediately, PCM chunks stream to backend every 500ms
2. Backend runs Track A (YAMNet) every 1 second → sound events appear as badges at the top of the screen and pulse the directional ring
3. User taps the center button → `start_track_b` sent to backend → HuBERT/heuristic emotion + faster-whisper ASR activate
4. Backend sends word tokens (with emotion labels) back to app → rendered as color-coded transcript
5. Backend sends emotion updates every 500ms → emoji in center button updates
6. User taps button again → `stop_track_b` → app navigates to Debrief screen with session summary

---

## Screens

| Screen | Description |
|---|---|
| **Main (idle)** | Directional ring + TAP TO START button. Ambient alerts shown at top. |
| **Main (active)** | Ring still running. Emotion emoji in center. Color-coded transcript at bottom. |
| **Debrief** | Duration, emotion breakdown bar chart, timeline, full color-coded transcript. Save/Discard. |
| **Info modal** | Color legend, ring legend, 4-step how-to-use. Opens via ⓘ button. |

---

## Emotion Color Reference

| Emotion | Color | Meaning |
|---|---|---|
| 😤 Angry | Red `#E53935` | Tense, frustrated |
| 😊 Happy | Amber `#FFB300` | Warm, positive |
| 😔 Sad | Indigo `#5C6BC0` | Low energy |
| 😰 Fearful | Purple `#8E24AA` | Nervous, anxious |
| 🤩 Excited | Orange `#FB8C00` | High energy |
| 😐 Neutral | Grey `#757575` | No strong emotion |
| 😮 Surprised | Teal `#00897B` | Startled |
