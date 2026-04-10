import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Platform, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { EMOTION_COLORS, EMOTION_EMOJIS, EmotionKey } from '../constants/emotions';
import { SavedSession, loadSessions, deleteSession } from '../utils/storage';

function formatDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today · ${time}`;
  if (d.toDateString() === yest.toDateString()) return `Yesterday · ${time}`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ` · ${time}`;
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${Math.floor(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function MiniTimeline({ session }: { session: SavedSession }) {
  if (!session.timeline || session.timeline.length === 0) return null;
  return (
    <View style={styles.miniTimeline}>
      {session.timeline.map((seg, i) => {
        const flex = (seg.endSec - seg.startSec) / Math.max(session.duration, 1);
        const color = EMOTION_COLORS[seg.emotion as EmotionKey]?.color ?? '#333';
        return <View key={i} style={[styles.miniSeg, { flex, backgroundColor: color }]} />;
      })}
    </View>
  );
}

function SessionCard({
  session,
  onPress,
  onDelete,
}: {
  session: SavedSession;
  onPress: () => void;
  onDelete: () => void;
}) {
  const dominant = session.emotionBreakdown?.[0];
  const emotion = dominant?.emotion as EmotionKey ?? 'neutral';
  const accentColor = EMOTION_COLORS[emotion]?.color ?? '#555';

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75} style={styles.card}>
      {/* Colored left accent */}
      <View style={[styles.cardAccent, { backgroundColor: accentColor }]} />

      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <View style={styles.cardLeft}>
            <Text style={styles.cardEmoji}>{EMOTION_EMOJIS[emotion]}</Text>
            <View>
              <Text style={[styles.cardEmotion, { color: accentColor }]}>
                {emotion.toUpperCase()}
                {dominant ? (
                  <Text style={styles.cardPercent}>  {dominant.percent}%</Text>
                ) : null}
              </Text>
              <Text style={styles.cardDate}>{formatDate(session.savedAt)}</Text>
            </View>
          </View>
          <View style={styles.cardRight}>
            <Text style={styles.cardDuration}>{formatDuration(session.duration)}</Text>
            <TouchableOpacity
              onPress={onDelete}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.deleteBtn}
            >
              <Text style={styles.deleteBtnText}>✕</Text>
            </TouchableOpacity>
          </View>
        </View>
        <MiniTimeline session={session} />
      </View>
    </TouchableOpacity>
  );
}

export default function LogsScreen() {
  const router = useRouter();
  const [sessions, setSessions] = useState<SavedSession[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSessions().then(s => {
      setSessions(s);
      setLoading(false);
    });
  }, []);

  const handleDelete = useCallback((id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert('Delete session?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteSession(id);
          setSessions(prev => prev.filter(s => s.id !== id));
        },
      },
    ]);
  }, []);

  const handleView = useCallback((session: SavedSession) => {
    router.push({
      pathname: '/debrief',
      params: { session: JSON.stringify(session), readonly: 'true' },
    });
  }, [router]);

  return (
    <SafeAreaView style={styles.safe}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={styles.title}>SESSIONS</Text>
        <View style={styles.headerRight}>
          {sessions.length > 0 && (
            <Text style={styles.count}>{sessions.length}</Text>
          )}
        </View>
      </View>

      {loading ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Loading…</Text>
        </View>
      ) : sessions.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyEmoji}>📭</Text>
          <Text style={styles.emptyTitle}>No sessions yet</Text>
          <Text style={styles.emptySubtitle}>
            Your conversations will appear here after you finish them.
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        >
          {sessions.map(s => (
            <SessionCard
              key={s.id}
              session={s}
              onPress={() => handleView(s)}
              onDelete={() => handleDelete(s.id)}
            />
          ))}
          <Text style={styles.listFooter}>
            {sessions.length} session{sessions.length !== 1 ? 's' : ''} saved
          </Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 16 : 10,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.10)',
  },
  backBtn: { padding: 8, width: 44 },
  backIcon: { color: '#999', fontSize: 22 },
  title: { color: '#E0E0E0', fontSize: 15, fontWeight: '700', letterSpacing: 5 },
  headerRight: { width: 44, alignItems: 'flex-end' },
  count: {
    color: '#888',
    fontSize: 11,
    fontWeight: '600',
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },

  list: { padding: 16, gap: 10, paddingBottom: 40 },

  card: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  cardAccent: {
    width: 3,
    borderRadius: 0,
  },
  cardBody: {
    flex: 1,
    padding: 14,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  cardEmoji: { fontSize: 26 },
  cardEmotion: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  cardPercent: {
    fontSize: 12,
    fontWeight: '400',
    letterSpacing: 0,
    opacity: 0.7,
  },
  cardDate: {
    color: '#555',
    fontSize: 11,
    marginTop: 2,
  },
  cardRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  cardDuration: {
    color: '#666',
    fontSize: 12,
    fontWeight: '500',
  },
  deleteBtn: { padding: 2 },
  deleteBtnText: { color: '#444', fontSize: 12 },

  miniTimeline: {
    flexDirection: 'row',
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    opacity: 0.7,
  },
  miniSeg: { height: '100%' },

  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 40,
  },
  emptyEmoji: { fontSize: 40, opacity: 0.4 },
  emptyTitle: { color: '#444', fontSize: 16, fontWeight: '600' },
  emptySubtitle: { color: '#333', fontSize: 13, textAlign: 'center', lineHeight: 20 },
  emptyText: { color: '#333', fontSize: 13 },

  listFooter: {
    color: '#2A2A2A',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
  },
});
