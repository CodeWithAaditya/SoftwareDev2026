import React, { useEffect, useRef } from 'react';
import { Animated, View, Text, StyleSheet } from 'react-native';

interface MeterProps {
  label: string;
  value: number;        // 0–1
  leftLabel: string;
  rightLabel: string;
  fillColor: string;
  visible: boolean;
}

function Meter({ label, value, leftLabel, rightLabel, fillColor, visible }: MeterProps) {
  const width = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: 300,
      useNativeDriver: false,
    }).start();
  }, [visible]);

  useEffect(() => {
    Animated.spring(width, {
      toValue: Math.max(0, Math.min(1, value)),
      useNativeDriver: false,
      friction: 8,
      tension: 40,
    }).start();
  }, [value]);

  return (
    <Animated.View style={[styles.meterBlock, { opacity }]}>
      <View style={styles.labelRow}>
        <Text style={styles.meterLabel}>{label}</Text>
        <View style={styles.endLabels}>
          <Text style={styles.endLabel}>{leftLabel}</Text>
          <Text style={styles.endLabel}>{rightLabel}</Text>
        </View>
      </View>
      <View style={styles.track}>
        <Animated.View
          style={[
            styles.fill,
            {
              width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
              backgroundColor: fillColor,
            },
          ]}
        />
        {/* Tick mark at center */}
        <View style={styles.centerTick} />
      </View>
    </Animated.View>
  );
}

interface Props {
  arousal: number;   // 0–1
  valence: number;   // -1 to 1, normalized to 0–1 for display
  visible: boolean;
}

export default function EmotionMeters({ arousal, valence, visible }: Props) {
  // valence comes in as -1…1, normalize to 0…1 for the bar
  const valenceNorm = (valence + 1) / 2;

  return (
    <View style={styles.container}>
      <Meter
        label="AROUSAL"
        value={arousal}
        leftLabel="calm"
        rightLabel="intense"
        fillColor="#FB8C00"
        visible={visible}
      />
      <Meter
        label="VALENCE"
        value={valenceNorm}
        leftLabel="negative"
        rightLabel="positive"
        fillColor="#4CAF50"
        visible={visible}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: 32,
    gap: 10,
    marginBottom: 20,
  },
  meterBlock: {
    gap: 5,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  meterLabel: {
    color: '#444',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 2,
  },
  endLabels: {
    flexDirection: 'row',
    gap: 12,
  },
  endLabel: {
    color: '#333',
    fontSize: 9,
    letterSpacing: 0.5,
  },
  track: {
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 2,
    overflow: 'visible',
    position: 'relative',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
    opacity: 0.85,
  },
  centerTick: {
    position: 'absolute',
    left: '50%',
    top: -2,
    width: 1,
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
});
