import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, View, Text, StyleSheet, ScrollView,
  TouchableOpacity, Share, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SessionData, WordToken } from '../hooks/useAuraBridge';
import { EMOTION_COLORS, EMOTION_EMOJIS, EmotionKey } from '../constants/emotions';
import { saveSession } from '../utils/storage';

function formatDuration(sec: number): string {
  if (sec < 60) return `${Math.floor(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function Divider() {
  return <View style={styles.divider} />;
}

function SectionLabel({ children }: { children: string }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

function EmotionBar({
  timeline, duration,
}: {
  timeline: SessionData['timeline'];
  duration: number;
}) {
  if (!timeline?.length) return null;
  return (
    <View style={styles.barTrack}>
      {timeline.map((seg, i) => {
        const flex = (seg.endSec - seg.startSec) / Math.max(duration, 1);
        const color = EMOTION_COLORS[seg.emotion as EmotionKey]?.color ?? '#333';
        return <View key={i} style={[styles.barSeg, { flex, backgroundColor: color }]} />;
      })}
    </View>
  );
}

function TimelineTicks({ duration }: { duration: number }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t =>
    t === 0 ? '0s' : formatDuration(t * duration)
  );
  return (
    <View style={styles.tickRow}>
      {ticks.map((t, i) => <Text key={i} style={styles.tickLabel}>{t}</Text>)}
    </View>
  );
}

export default function DebriefScreen() {
  const router = useRouter();
  const { session: raw, readonly } = useLocalSearchParams<{ session: string; readonly?: string }>();
  const isReadonly = readonly === 'true';

  const session: SessionData | null = useMemo(() => {
    try { return JSON.parse(raw || ''); } catch { return null; }
  }, [raw]);

  // Auto-save on fresh sessions
  const [savedBadge, setSavedBadge] = useState(false);
  const badgeOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!session || isReadonly) return;
    saveSession(session).then(() => {
      setSavedBadge(true);
      Animated.sequence([
        Animated.timing(badgeOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.delay(1800),
        Animated.timing(badgeOpacity, { toValue: 0, duration: 400, useNativeDriver: true }),
      ]).start();
    });
  }, []);

  const handleShare = async () => {
    if (!session) return;
    const lines = session.transcript.map(t => t.word).join(' ');
    const breakdown = session.emotionBreakdown
      .map(e => `${EMOTION_EMOJIS[e.emotion]} ${e.emotion} ${e.percent}%`)
      .join('\n');
    await Share.share({
      message: `AuraBridge · ${formatDuration(session.duration)}\n\n${breakdown}\n\n${lines}`,
    });
  };

  if (!session) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.errorState}>
          <Text style={styles.errorEmoji}>⚠️</Text>
          <Text style={styles.errorText}>No session data found.</Text>
          <TouchableOpacity onPress={() => router.back()} style={styles.errorBtn}>
            <Text style={styles.errorBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const dominant = session.emotionBreakdown?.[0];
  const dominantEmotion = dominant?.emotion as EmotionKey ?? 'neutral';
  const accentColor = EMOTION_COLORS[dominantEmotion]?.color ?? '#888';

  return (
    <SafeAreaView style={styles.safe}>

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>DEBRIEF</Text>
        <Animated.View style={[styles.savedBadge, { opacity: badgeOpacity }]}>
          <Text style={styles.savedBadgeText}>✓ Saved</Text>
        </Animated.View>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >

        {/* Hero */}
        <Card>
          <View style={[styles.heroAccent, { backgroundColor: accentColor }]} />
          <View style={styles.heroContent}>
            <Text style={styles.heroEmoji}>{EMOTION_EMOJIS[dominantEmotion]}</Text>
            <View style={styles.heroText}>
              <Text style={[styles.heroEmotion, { color: accentColor }]}>
                {dominantEmotion.charAt(0).toUpperCase() + dominantEmotion.slice(1)}
              </Text>
              {dominant && (
                <Text style={styles.heroPercent}>{dominant.percent}% of conversation</Text>
              )}
              <Text style={styles.heroDuration}>{formatDuration(session.duration)}</Text>
            </View>
          </View>
        </Card>

        <Divider />

        {/* Emotion breakdown */}
        <SectionLabel>EMOTION BREAKDOWN</SectionLabel>
        <Card>
          {session.emotionBreakdown.map((entry, i) => {
            const color = EMOTION_COLORS[entry.emotion as EmotionKey]?.color ?? '#555';
            return (
              <View
                key={entry.emotion}
                style={[styles.breakdownRow, i < session.emotionBreakdown.length - 1 && styles.breakdownRowBorder]}
              >
                <Text style={styles.breakdownEmoji}>{EMOTION_EMOJIS[entry.emotion as EmotionKey]}</Text>
                <Text style={styles.breakdownName}>
                  {entry.emotion.charAt(0).toUpperCase() + entry.emotion.slice(1)}
                </Text>
                <View style={styles.breakdownBarBg}>
                  <View style={[styles.breakdownBarFill, { width: `${entry.percent}%` as any, backgroundColor: color }]} />
                </View>
                <Text style={[styles.breakdownPct, { color }]}>{entry.percent}%</Text>
              </View>
            );
          })}
        </Card>

        <Divider />

        {/* Timeline */}
        <SectionLabel>EMOTION OVER TIME</SectionLabel>
        <Card>
          <EmotionBar timeline={session.timeline} duration={session.duration} />
          <TimelineTicks duration={session.duration} />

          {/* Legend */}
          <View style={styles.legendRow}>
            {session.emotionBreakdown.filter(e => e.percent > 0).slice(0, 4).map(e => (
              <View key={e.emotion} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: EMOTION_COLORS[e.emotion as EmotionKey]?.color }]} />
                <Text style={styles.legendLabel}>{e.emotion}</Text>
              </View>
            ))}
          </View>
        </Card>

        <Divider />

        {/* Transcript */}
        <SectionLabel>TRANSCRIPT</SectionLabel>
        {session.transcript.length > 0 ? (
          <Card>
            <Text style={styles.transcript}>
              {session.transcript.map((token: WordToken, i: number) => {
                const s = EMOTION_COLORS[token.emotion as EmotionKey] ?? EMOTION_COLORS.neutral;
                return (
                  <Text
                    key={i}
                    style={{
                      color: s.color,
                      fontWeight: s.weight as any,
                      fontStyle: s.italic ? 'italic' : 'normal',
                      opacity: 0.45 + token.confidence * 0.55,
                      fontSize: 15,
                      lineHeight: 26,
                    }}
                  >
                    {token.word}{' '}
                  </Text>
                );
              })}
            </Text>
          </Card>
        ) : (
          <Card>
            <Text style={styles.emptyTranscript}>No transcript recorded.</Text>
          </Card>
        )}

        <Divider />

        {/* Actions */}
        <View style={styles.actions}>
          {!isReadonly && (
            <TouchableOpacity style={styles.shareBtn} onPress={handleShare}>
              <Text style={styles.shareBtnText}>Share</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.doneBtn, isReadonly && styles.doneBtnFull]}
            onPress={() => router.back()}
          >
            <Text style={styles.doneBtnText}>Done</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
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
    paddingTop: Platform.OS === 'android' ? 12 : 4,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  backBtn: { padding: 8, width: 44 },
  backIcon: { color: '#888', fontSize: 20 },
  headerTitle: { color: '#444', fontSize: 11, fontWeight: '700', letterSpacing: 3 },
  savedBadge: {
    width: 72,
    alignItems: 'flex-end',
  },
  savedBadgeText: {
    color: '#4CAF50',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
  },

  body: { padding: 20, paddingBottom: 48, gap: 0 },

  card: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 16,
    overflow: 'hidden',
  },

  divider: {
    height: 20,
  },

  sectionLabel: {
    color: '#444',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 10,
  },

  // Hero
  heroAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    opacity: 0.6,
  },
  heroContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingTop: 6,
  },
  heroEmoji: { fontSize: 56 },
  heroText: { flex: 1, gap: 3 },
  heroEmotion: { fontSize: 24, fontWeight: '700' },
  heroPercent: { color: '#666', fontSize: 13 },
  heroDuration: { color: '#444', fontSize: 12, marginTop: 4 },

  // Breakdown
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  breakdownRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  breakdownEmoji: { fontSize: 15, width: 22, textAlign: 'center' },
  breakdownName: { color: '#888', fontSize: 12, width: 72 },
  breakdownBarBg: {
    flex: 1,
    height: 5,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  breakdownBarFill: { height: '100%', borderRadius: 3, opacity: 0.9 },
  breakdownPct: { fontSize: 12, fontWeight: '600', width: 34, textAlign: 'right' },

  // Timeline
  barTrack: {
    flexDirection: 'row',
    height: 16,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 8,
  },
  barSeg: { height: '100%' },
  tickRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  tickLabel: { color: '#444', fontSize: 9, letterSpacing: 0.3 },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.06)',
    paddingTop: 12,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 3.5 },
  legendLabel: { color: '#555', fontSize: 10 },

  // Transcript
  transcript: { flexWrap: 'wrap', lineHeight: 28 },
  emptyTranscript: { color: '#333', fontSize: 13, fontStyle: 'italic' },

  // Actions
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  shareBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  shareBtnText: { color: '#0A0A0A', fontWeight: '700', fontSize: 15, letterSpacing: 0.3 },
  doneBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  doneBtnFull: { flex: 1 },
  doneBtnText: { color: '#888', fontWeight: '600', fontSize: 15 },

  // Error state
  errorState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  errorEmoji: { fontSize: 32 },
  errorText: { color: '#555', fontSize: 14 },
  errorBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 10,
  },
  errorBtnText: { color: '#888', fontSize: 14 },
});
