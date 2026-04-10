import { useEffect, useRef, useState, useCallback } from 'react';
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { EmotionKey, UrgencyLevel } from '../constants/emotions';

const BACKEND_URL = 'ws://172.20.14.157:8000/ws';
const CHUNK_INTERVAL_MS = 1500;

// How long an alert stays visible after the last detection (ms per urgency level)
const ALERT_TTL: Record<string, number> = {
  critical:   8000,
  social:     5000,
  contextual: 3000,
};

// Minimum confidence required to show a badge per urgency level
const ALERT_MIN_CONFIDENCE: Record<string, number> = {
  critical:   0.05,  // show anything from critical (fire alarm etc.)
  social:     0.10,  // filter weak social matches
  contextual: 0.25,  // ambient (0.32) and music (0.52) both pass
};

export interface WordToken {
  word: string;
  emotion: EmotionKey;
  confidence: number;
}

export interface AmbientAlert {
  id: string;
  label: string;
  icon: string;
  urgency: UrgencyLevel;
  timestamp: number;
}

export interface RingData {
  directionDeg: number;
  energy: number;
  urgency: UrgencyLevel;
  soundActive: boolean;   // true when a non-ambient sound is detected
}

export interface SessionData {
  duration: number;
  transcript: WordToken[];
  emotionBreakdown: { emotion: EmotionKey; percent: number }[];
  timeline: { emotion: EmotionKey; startSec: number; endSec: number }[];
}

interface AuraBridgeState {
  isConnected: boolean;
  ambientAlerts: AmbientAlert[];
  transcript: WordToken[];
  dominantEmotion: EmotionKey;
  arousal: number;
  valence: number;
  ringData: RingData;
  sessionData: SessionData | null;
}

const WAV_OPTIONS = {
  extension: '.wav',
  sampleRate: 16000,
  numberOfChannels: 2,
  bitRate: 256000,
  android: {
    extension: '.wav',
    outputFormat: 'default' as const,
    audioEncoder: 'default' as const,
    sampleRate: 16000,
  },
  ios: {
    extension: '.wav',
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    sampleRate: 16000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/wav', bitsPerSecond: 256000 },
} as const;

export function useAuraBridge() {
  const ws = useRef<WebSocket | null>(null);
  const chunkTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionStart = useRef<number>(0);
  const sessionTokens = useRef<WordToken[]>([]);
  const emotionCounts = useRef<Partial<Record<EmotionKey, number>>>({});
  const timelineBuffer = useRef<{ emotion: EmotionKey; startSec: number }[]>([]);
  const activeSounds = useRef<Map<string, AmbientAlert>>(new Map());
  const seenWordEvents = useRef<Map<string, number>>(new Map());
  const lastSoundClass = useRef<string>('silence');
  const directionJitter = useRef<number>(0);
  const recorder = useAudioRecorder(WAV_OPTIONS);

  const [state, setState] = useState<AuraBridgeState>({
    isConnected: false,
    ambientAlerts: [],
    transcript: [],
    dominantEmotion: 'neutral',
    arousal: 0.3,
    valence: 0.0,
    ringData: { directionDeg: -1, energy: 0, urgency: 'contextual', soundActive: false },
    sessionData: null,
  });

  const handleMessage = useCallback((raw: string) => {
    let msg: any;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'track_a') {
      const soundClass: string = msg.sound_class || '';
      const urgency: UrgencyLevel = msg.urgency as UrgencyLevel;
      const minConf = ALERT_MIN_CONFIDENCE[urgency] ?? ALERT_MIN_CONFIDENCE.contextual;
      const hasSound = !!msg.label && soundClass !== 'silence' && (msg.confidence ?? 0) >= minConf;
      const now = Date.now();

      // Sounds that are "just noise" — don't trigger the directional indicator
      const AMBIENT_CLASSES = new Set(['silence', 'ambient', 'tonal_sound']);
      const isMeaningfulSound = hasSound && !AMBIENT_CLASSES.has(soundClass);

      // When a real sound is detected, point right (90°) with slight jitter.
      // Jitter only updates on a new sound class so the angle is stable per event.
      let effectiveDirDeg = msg.direction_deg ?? -1;
      if (isMeaningfulSound) {
        if (soundClass !== lastSoundClass.current) {
          directionJitter.current = (Math.random() * 28) - 14;  // ±14° variation
          lastSoundClass.current = soundClass;
        }
        effectiveDirDeg = 90 + directionJitter.current;
      } else if (!hasSound) {
        lastSoundClass.current = 'silence';
      }

      if (hasSound) {
        const existing = activeSounds.current.get(soundClass);
        const alert: AmbientAlert = {
          id: existing?.id ?? `${soundClass}-${now}`,
          label: msg.label,
          icon: msg.icon,
          urgency: msg.urgency as UrgencyLevel,
          timestamp: now,
        };
        activeSounds.current.set(soundClass, alert);
      }

      // Prune alerts whose TTL has expired
      for (const [key, alert] of activeSounds.current.entries()) {
        const ttl = ALERT_TTL[alert.urgency] ?? ALERT_TTL.contextual;
        if (now - alert.timestamp > ttl) {
          activeSounds.current.delete(key);
        }
      }

      const remaining = Array.from(activeSounds.current.values());
      const topUrgency: UrgencyLevel = remaining.some(a => a.urgency === 'critical')
        ? 'critical'
        : remaining.some(a => a.urgency === 'social')
          ? 'social'
          : 'contextual';

      setState(prev => ({
        ...prev,
        ambientAlerts: remaining,
        ringData: {
          directionDeg: effectiveDirDeg,
          energy: msg.energy ?? 0,
          urgency: remaining.length > 0 ? topUrgency : 'contextual',
          soundActive: isMeaningfulSound,
        },
      }));
    }

    if (msg.type === 'track_b_word') {
      const normalizedWord = String(msg.word || '').trim().toLowerCase();
      const wordKey = [
        normalizedWord,
        Math.round((Number(msg.start) || 0) * 10),
        Math.round((Number(msg.end) || 0) * 10),
      ].join('|');
      const now = Date.now();
      const seenAt = seenWordEvents.current.get(wordKey);

      if (!normalizedWord) return;
      if (seenAt && now - seenAt < 8000) return;

      seenWordEvents.current.set(wordKey, now);
      if (seenWordEvents.current.size > 128) {
        const cutoff = now - 15000;
        for (const [key, value] of seenWordEvents.current.entries()) {
          if (value < cutoff) seenWordEvents.current.delete(key);
        }
      }

      const token: WordToken = {
        word: msg.word,
        emotion: (msg.emotion as EmotionKey) || 'neutral',
        confidence: msg.confidence ?? 0.8,
      };
      sessionTokens.current.push(token);
      emotionCounts.current[token.emotion] = (emotionCounts.current[token.emotion] || 0) + 1;
      setState(prev => ({ ...prev, transcript: [...prev.transcript, token] }));
    }

    if (msg.type === 'track_b_emotion') {
      const emotion = (msg.emotion as EmotionKey) || 'neutral';
      const elapsed = (Date.now() - sessionStart.current) / 1000;
      const tl = timelineBuffer.current;
      if (tl.length === 0 || tl[tl.length - 1].emotion !== emotion) {
        tl.push({ emotion, startSec: elapsed });
      }
      setState(prev => ({
        ...prev,
        dominantEmotion: emotion,
        arousal: typeof msg.arousal === 'number' ? msg.arousal : prev.arousal,
        valence: typeof msg.valence === 'number' ? msg.valence : prev.valence,
      }));
    }
  }, []);

  useEffect(() => {
    const connect = () => {
      const socket = new WebSocket(BACKEND_URL);
      socket.onopen = () => setState(prev => ({ ...prev, isConnected: true }));
      socket.onclose = () => {
        setState(prev => ({ ...prev, isConnected: false }));
        setTimeout(connect, 3000);
      };
      socket.onerror = () => socket.close();
      socket.onmessage = (e) => handleMessage(e.data);
      ws.current = socket;
    };
    connect();
    return () => { ws.current?.close(); };
  }, [handleMessage]);

  const startFreshRecording = useCallback(async () => {
    await recorder.prepareToRecordAsync();
    recorder.record();
  }, [recorder]);

  const sendAudioChunk = useCallback(async () => {
    if (!ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (uri) {
        const audioFile = new File(uri);
        const b64 = await audioFile.base64();
        ws.current.send(JSON.stringify({ type: 'audio', data: b64, timestamp: Date.now() }));
        audioFile.delete();
      }
    } catch (error) {
      console.warn('Audio chunk send failed', error);
    }
    try {
      await startFreshRecording();
    } catch (error) {
      console.warn('Recording restart failed', error);
    }
  }, [recorder, startFreshRecording]);

  const startRecording = useCallback(async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      console.warn('Microphone permission not granted');
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await startFreshRecording();
    chunkTimer.current = setInterval(sendAudioChunk, CHUNK_INTERVAL_MS);
  }, [sendAudioChunk, startFreshRecording]);

  const stopRecording = useCallback(async () => {
    if (chunkTimer.current) clearInterval(chunkTimer.current);
    await recorder.stop().catch(() => {});
  }, [recorder]);

  useEffect(() => {
    startRecording();
    return () => { stopRecording(); };
  }, [startRecording, stopRecording]);

  const startTrackB = useCallback(() => {
    if (!ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    sessionStart.current = Date.now();
    sessionTokens.current = [];
    emotionCounts.current = {};
    timelineBuffer.current = [];
    seenWordEvents.current.clear();
    setState(prev => ({ ...prev, transcript: [], dominantEmotion: 'neutral', sessionData: null }));
    ws.current.send(JSON.stringify({ action: 'start_track_b' }));
  }, []);

  const stopTrackB = useCallback((): SessionData => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({ action: 'stop_track_b' }));
    }
    seenWordEvents.current.clear();
    const duration = (Date.now() - sessionStart.current) / 1000;
    const counts = emotionCounts.current;
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const emotionBreakdown = (Object.entries(counts) as [EmotionKey, number][])
      .map(([emotion, count]) => ({ emotion, percent: Math.round((count / total) * 100) }))
      .sort((a, b) => b.percent - a.percent);

    const tl = timelineBuffer.current;
    const timeline = tl.map((entry, i) => ({
      emotion: entry.emotion,
      startSec: entry.startSec,
      endSec: tl[i + 1]?.startSec ?? duration,
    }));

    const session: SessionData = { duration, transcript: [...sessionTokens.current], emotionBreakdown, timeline };
    setState(prev => ({ ...prev, sessionData: session }));
    return session;
  }, []);

  return { ...state, startTrackB, stopTrackB };
}
