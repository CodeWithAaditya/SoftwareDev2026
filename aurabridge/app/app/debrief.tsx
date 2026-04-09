import React, { useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Share, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SessionData, WordToken } from '../hooks/useAuraBridge';
import { EMOTION_COLORS, EMOTION_EMOJIS, EmotionKey } from '../constants/emotions';

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}m ${s}s`;
}

function EmotionBar({ timeline, duration }: {
  timeline: SessionData['timeline'];
  duration: number;
}) {
  if (!timeline || timeline.length === 0) return null;
  return (
    <View style={styles.barTrack}>
      {timeline.map((seg, i) => {
        const segDur = seg.endSec - seg.startSec;
        const flex = segDur / Math.max(duration, 1);
        const color = EMOTION_COLORS[seg.emotion as EmotionKey]?.color || '#555';
        return (
          <View
            key={i}
            style={[styles.barSegment, { flex, backgroundColor: color }]}
          />
        );
      })}
    </View>
  );
}

function TimelineLabels({ timeline, duration }: {
  timeline: SessionData['timeline'];
  duration: number;
}) {
  // Show tick marks at 0, 25%, 50%, 75%, 100%
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => ({
    sec: Math.round(t * duration),
    label: formatDuration(t * duration),
  }));
  return (
    <View style={styles.tickRow}>
      {ticks.map((t, i) => (
        <Text key={i} style={styles.tickLabel}>{t.label}</Text>
      ))}
    </View>
  );
}

export default function DebriefScreen() {
  const router = useRouter();
  const { session: raw } = useLocalSearchParams<{ session: string }>();

  const session: SessionData | null = useMemo(() => {
    try { return JSON.parse(raw || ''); } catch { return null; }
  }, [raw]);

  const handleSave = async () => {
    if (!session) return;
    const lines = session.transcript.map(t => t.word).join(' ');
    const emotionSummary = session.emotionBreakdown
      .map(e => `${EMOTION_EMOJIS[e.emotion]} ${e.emotion} ${e.percent}%`)
      .join('\n');
    const text = `AuraBridge Conversation Debrief\nDuration: ${formatDuration(session.duration)}\n\nEmotions:\n${emotionSummary}\n\nTranscript:\n${lines}`;
    await Share.share({ message: text });
  };

  if (!session) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={styles.error}>No session data.</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const dominant = session.emotionBreakdown[0];

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.title}>DEBRIEF</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>

        {/* Duration + dominant emotion */}
        <View style={styles.heroRow}>
          <Text style={styles.heroEmoji}>
            {dominant ? EMOTION_EMOJIS[dominant.emotion] : '😐'}
          </Text>
          <View>
            <Text style={styles.heroLabel}>
              {dominant ? `${dominant.emotion.charAt(0).toUpperCase() + dominant.emotion.slice(1)} (${dominant.percent}%)` : 'No data'}
            </Text>
            <Text style={styles.duration}>{formatDuration(session.duration)}</Text>
          </View>
        </View>

        <Divider />

        {/* Emotion breakdown */}
        <SectionTitle>EMOTION BREAKDOWN</SectionTitle>
        {session.emotionBreakdown.map(entry => (
          <View key={entry.emotion} style={styles.breakdownRow}>
            <Text style={styles.breakdownEmoji}>{EMOTION_EMOJIS[entry.emotion]}</Text>
            <View style={styles.breakdownBarBg}>
              <View
                style={[
                  styles.breakdownBarFill,
                  {
                    width: `${entry.percent}%` as any,
                    backgroundColor: EMOTION_COLORS[entry.emotion]?.color,
                  },
                ]}
              />
            </View>
            <Text style={[styles.breakdownPct, { color: EMOTION_COLORS[entry.emotion]?.color }]}>
              {entry.percent}%
            </Text>
          </View>
        ))}

        <Divider />

        {/* Timeline */}
        <SectionTitle>EMOTION OVER TIME</SectionTitle>
        <EmotionBar timeline={session.timeline} duration={session.duration} />
        <TimelineLabels timeline={session.timeline} duration={session.duration} />

        <Divider />

        {/* Transcript */}
        <SectionTitle>TRANSCRIPT</SectionTitle>
        <Text style={styles.transcriptText}>
          {session.transcript.map((token: WordToken, i: number) => {
            const style = EMOTION_COLORS[token.emotion as EmotionKey] || EMOTION_COLORS.neutral;
            return (
              <Text
                key={i}
                style={{
                  color: style.color,
                  fontWeight: style.weight as any,
                  fontStyle: style.italic ? 'italic' : 'normal',
                  opacity: 0.4 + token.confidence * 0.6,
                  fontSize: 14,
                  lineHeight: 24,
                }}
              >
                {token.word}{' '}
              </Text>
            );
          })}
        </Text>

        <Divider />

        {/* Actions */}
        <View style={styles.actions}>
          <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
            <Text style={styles.saveBtnText}>Save</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.discardBtn} onPress={() => router.back()}>
            <Text style={styles.discardBtnText}>Discard</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

function Divider() {
  return <View style={styles.divider} />;
}

function SectionTitle({ children }: { children: string }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  error: { color: '#555', textAlign: 'center', marginTop: 40 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 12 : 4,
    paddingBottom: 12,
  },
  backBtn: { padding: 8, width: 40 },
  backText: { color: '#888', fontSize: 20 },
  title: { color: '#333', fontSize: 11, fontWeight: '700', letterSpacing: 3 },
  body: { padding: 20, paddingBottom: 48 },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 24,
  },
  heroEmoji: { fontSize: 52 },
  heroLabel: { color: '#fff', fontSize: 22, fontWeight: '600' },
  duration: { color: '#555', fontSize: 13, marginTop: 2 },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.07)',
    marginVertical: 24,
  },
  sectionTitle: {
    color: '#444',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 16,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 10,
  },
  breakdownEmoji: { fontSize: 16, width: 24, textAlign: 'center' },
  breakdownBarBg: {
    flex: 1,
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  breakdownBarFill: {
    height: '100%',
    borderRadius: 3,
    opacity: 0.85,
  },
  breakdownPct: {
    fontSize: 12,
    fontWeight: '600',
    width: 36,
    textAlign: 'right',
  },
  barTrack: {
    flexDirection: 'row',
    height: 14,
    borderRadius: 7,
    overflow: 'hidden',
    marginBottom: 6,
  },
  barSegment: {
    height: '100%',
  },
  tickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tickLabel: {
    color: '#444',
    fontSize: 9,
    letterSpacing: 0.5,
  },
  transcriptText: {
    flexWrap: 'wrap',
    lineHeight: 26,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  saveBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#0A0A0A',
    fontWeight: '700',
    fontSize: 15,
    letterSpacing: 0.5,
  },
  discardBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  discardBtnText: {
    color: '#555',
    fontWeight: '600',
    fontSize: 15,
  },
});
