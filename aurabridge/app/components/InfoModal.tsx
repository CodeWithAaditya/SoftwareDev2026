import React from 'react';
import {
  Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet
} from 'react-native';
import { EMOTION_COLORS, EMOTION_EMOJIS, EMOTION_DESCRIPTIONS, EmotionKey } from '../constants/emotions';

interface Props {
  visible: boolean;
  onClose: () => void;
}

const EMOTION_KEYS: EmotionKey[] = ['angry', 'happy', 'sad', 'fearful', 'excited', 'neutral', 'surprised'];

export default function InfoModal({ visible, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>AuraBridge</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Section title="COLOR GUIDE — SPEECH EMOTION">
              {EMOTION_KEYS.map(key => (
                <View key={key} style={styles.row}>
                  <Text style={styles.emoji}>{EMOTION_EMOJIS[key]}</Text>
                  <View style={[styles.colorDot, { backgroundColor: EMOTION_COLORS[key].color }]} />
                  <View style={styles.rowText}>
                    <Text style={[styles.emotionName, { color: EMOTION_COLORS[key].color }]}>
                      {key.charAt(0).toUpperCase() + key.slice(1)}
                    </Text>
                    <Text style={styles.emotionDesc}>{EMOTION_DESCRIPTIONS[key]}</Text>
                  </View>
                </View>
              ))}
              <Text style={styles.note}>
                Word brightness = model confidence. Faded word = less certain.
              </Text>
            </Section>

            <Section title="SOUND RING">
              {[
                { color: '#4CAF50', label: 'Green', desc: 'Quiet / no notable sounds' },
                { color: '#FFC107', label: 'Yellow', desc: 'Social cue — doorbell, phone, knock' },
                { color: '#F44336', label: 'Red', desc: 'Safety alert — alarm, siren, crash' },
              ].map(item => (
                <View key={item.label} style={styles.row}>
                  <View style={[styles.colorDot, { backgroundColor: item.color, marginLeft: 0 }]} />
                  <View style={styles.rowText}>
                    <Text style={[styles.emotionName, { color: item.color }]}>{item.label} ring</Text>
                    <Text style={styles.emotionDesc}>{item.desc}</Text>
                  </View>
                </View>
              ))}
              <Text style={styles.note}>
                Lit sector = approximate direction sound is coming from.
              </Text>
            </Section>

            <Section title="HOW TO USE">
              {[
                'Keep the app open — the ambient ring monitors your environment at all times.',
                'When entering a conversation, tap the center button to start listening.',
                'Read the colored words at the bottom — both content and emotion are shown.',
                'Tap the center button again to end. A debrief of the conversation appears.',
              ].map((step, i) => (
                <View key={i} style={styles.stepRow}>
                  <Text style={styles.stepNum}>{i + 1}</Text>
                  <Text style={styles.stepText}>{step}</Text>
                </View>
              ))}
            </Section>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#111',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    padding: 24,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 1,
  },
  closeBtn: {
    padding: 8,
  },
  closeText: {
    color: '#888',
    fontSize: 18,
  },
  section: {
    marginBottom: 28,
  },
  sectionTitle: {
    color: '#555',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 10,
  },
  emoji: {
    fontSize: 20,
    width: 28,
    textAlign: 'center',
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: 2,
  },
  rowText: {
    flex: 1,
  },
  emotionName: {
    fontSize: 13,
    fontWeight: '600',
  },
  emotionDesc: {
    color: '#666',
    fontSize: 11,
    marginTop: 1,
  },
  note: {
    color: '#444',
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 6,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
    alignItems: 'flex-start',
  },
  stepNum: {
    color: '#555',
    fontSize: 13,
    fontWeight: '700',
    width: 18,
    marginTop: 1,
  },
  stepText: {
    color: '#aaa',
    fontSize: 13,
    flex: 1,
    lineHeight: 20,
  },
});
