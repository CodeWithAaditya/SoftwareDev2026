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
        <TouchableOpacity onPress={() => setInfoVisible(true)} style={styles.infoBtn}>
          <Text style={styles.infoBtnText}>ⓘ</Text>
        </TouchableOpacity>
        <Text style={styles.appName}>AURABRIDGE</Text>
        <View style={styles.connDot}>
          <View style={[styles.dot, { backgroundColor: isConnected ? '#4CAF50' : '#555' }]} />
        </View>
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
    paddingTop: Platform.OS === 'android' ? 12 : 4,
    paddingBottom: 8,
  },
  infoBtn: {
    padding: 8,
    width: 40,
  },
  infoBtnText: {
    color: '#555',
    fontSize: 20,
  },
  appName: {
    color: '#333',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 3,
  },
  connDot: {
    width: 40,
    alignItems: 'flex-end',
    padding: 8,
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
