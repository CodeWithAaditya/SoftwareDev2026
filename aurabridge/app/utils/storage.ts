import * as FileSystem from 'expo-file-system';
import { SessionData } from '../hooks/useAuraBridge';
import { EmotionKey } from '../constants/emotions';

export interface SavedSession extends SessionData {
  id: string;
  savedAt: number; // unix ms
}

const PATH = FileSystem.documentDirectory + 'aurabridge_sessions.json';

async function readAll(): Promise<SavedSession[]> {
  try {
    const info = await FileSystem.getInfoAsync(PATH);
    if (!info.exists) return [];
    const raw = await FileSystem.readAsStringAsync(PATH);
    return JSON.parse(raw) as SavedSession[];
  } catch {
    return [];
  }
}

async function writeAll(sessions: SavedSession[]): Promise<void> {
  await FileSystem.writeAsStringAsync(PATH, JSON.stringify(sessions));
}

export async function saveSession(session: SessionData): Promise<SavedSession> {
  const all = await readAll();
  const entry: SavedSession = {
    ...session,
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: Date.now(),
  };
  await writeAll([entry, ...all]);
  return entry;
}

export async function loadSessions(): Promise<SavedSession[]> {
  return readAll();
}

export async function deleteSession(id: string): Promise<void> {
  const all = await readAll();
  await writeAll(all.filter(s => s.id !== id));
}
