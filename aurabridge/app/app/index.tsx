import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, StatusBar, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { useAuraBridge } from '../hooks/useAuraBridge';
import DirectionalRing from '../components/DirectionalRing';
import CenterButton from '../components/CenterButton';
import AmbientAlertBadges from '../components/AmbientAlertBadge';
import TranscriptBlurb from '../components/TranscriptBlurb';
import EmotionMeters from '../components/EmotionMeters';
import InfoModal from '../components/InfoModal';

export default function MainScreen() {
  const router = useRouter();
  const [infoVisible, setInfoVisible] = useState(false);
  const [isConversationActive, setIsConversationActive] = useState(false);

  const {
    isConnected,
    ambientAlerts,
    transcript,
    dominantEmotion,
    arousal,
    valence,
    ringData,
    startTrackB,
    stopTrackB,
  } = useAuraBridge();

  const handleCenterPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    if (!isConversationActive) {
      setIsConversationActive(true);
      startTrackB();
    } else {
      const session = stopTrackB();
      setIsConversationActive(false);
      router.push({
        pathname: '/debrief',
        params: { session: JSON.stringify(session) },
      });
    }
  }, [isConversationActive, startTrackB, stopTrackB, router]);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />

      {/* Header row */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => setInfoVisible(true)} style={styles.headerBtn}>
          <Text style={styles.headerBtnText}>ⓘ</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.appName}>HEARO</Text>
          <View style={[styles.dot, { backgroundColor: isConnected ? '#4CAF50' : '#333' }]} />
        </View>
        <TouchableOpacity
          onPress={() => router.push('/logs')}
          style={styles.headerBtn}
          disabled={isConversationActive}
        >
          <Text style={[styles.headerBtnText, isConversationActive && styles.headerBtnDisabled]}>
            ☰
          </Text>
        </TouchableOpacity>
      </View>

      {/* Ambient alert strip */}
      <AmbientAlertBadges alerts={ambientAlerts} />

      {/* Center: ring + button */}
      <View style={styles.center}>
        <View style={styles.ringWrapper}>
          <DirectionalRing
            directionDeg={ringData.directionDeg}
            energy={ringData.energy}
            urgency={ringData.urgency}
            isActive={isConversationActive}
            soundActive={ringData.soundActive}
          />
          <View style={styles.buttonOverlay}>
            <CenterButton
              isActive={isConversationActive}
              emotion={dominantEmotion}
              onPress={handleCenterPress}
            />
          </View>
        </View>
        {isConversationActive && (
          <Text style={styles.stopHint}>tap to end</Text>
        )}
      </View>

      {/* Arousal / valence meters — visible only when conversation active */}
      <EmotionMeters
        arousal={arousal}
        valence={valence}
        visible={isConversationActive}
      />

      {/* Transcript at bottom */}
      <TranscriptBlurb tokens={transcript} isActive={isConversationActive} />

      <InfoModal visible={infoVisible} onClose={() => setInfoVisible(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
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
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBtnText: {
    color: '#888',
    fontSize: 22,
  },
  headerBtnDisabled: {
    opacity: 0.25,
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  appName: {
    color: '#E0E0E0',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  ringWrapper: {
    width: 260,
    height: 260,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopHint: {
    color: '#333',
    fontSize: 11,
    letterSpacing: 2,
    marginTop: -4,
  },
});
