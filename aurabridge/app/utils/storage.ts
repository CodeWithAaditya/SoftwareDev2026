import { SessionData } from '../hooks/useAuraBridge';
import { EmotionKey } from '../constants/emotions';

export interface SavedSession extends SessionData {
  id: string;
  savedAt: number; // unix ms
}

// In-memory only — cleared when the app restarts.
let sessions: SavedSession[] = [];

export async function saveSession(session: SessionData): Promise<SavedSession> {
  const entry: SavedSession = {
    ...session,
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: Date.now(),
  };
  sessions = [entry, ...sessions];
  return entry;
}

export async function loadSessions(): Promise<SavedSession[]> {
  return sessions;
}

export async function deleteSession(id: string): Promise<void> {
  sessions = sessions.filter(s => s.id !== id);
}
