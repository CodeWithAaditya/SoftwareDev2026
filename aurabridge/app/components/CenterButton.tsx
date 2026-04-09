import React, { useEffect, useRef } from 'react';
import { Animated, TouchableOpacity, Text, StyleSheet, View } from 'react-native';
import { EmotionKey, EMOTION_EMOJIS, EMOTION_COLORS } from '../constants/emotions';

interface Props {
  isActive: boolean;
  emotion: EmotionKey;
  onPress: () => void;
}

export default function CenterButton({ isActive, emotion, onPress }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: isActive ? 1.08 : 1.0, useNativeDriver: true, friction: 6 }),
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
  }, [isActive, emotion]);

  const glowColor = isActive ? EMOTION_COLORS[emotion].color : '#FFFFFF';

  return (
    <Animated.View style={[styles.wrapper, { transform: [{ scale }] }]}>
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.85}
        style={[
          styles.button,
          {
            backgroundColor: isActive ? '#1A1A1A' : '#FFFFFF',
            shadowColor: glowColor,
            shadowOpacity: isActive ? 0.7 : 0.2,
            shadowRadius: isActive ? 24 : 8,
            borderColor: glowColor,
            borderWidth: isActive ? 1.5 : 0,
          },
        ]}
      >
        {isActive ? (
          <Text style={styles.emoji}>{EMOTION_EMOJIS[emotion]}</Text>
        ) : (
          <View style={styles.idleContent}>
            <Text style={styles.idleIcon}>◎</Text>
            <Text style={styles.idleLabel}>TAP TO START</Text>
          </View>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    width: 130,
    height: 130,
    borderRadius: 65,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  emoji: {
    fontSize: 52,
  },
  idleContent: {
    alignItems: 'center',
    gap: 4,
  },
  idleIcon: {
    fontSize: 28,
    color: '#0A0A0A',
    opacity: 0.6,
  },
  idleLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#0A0A0A',
    letterSpacing: 1.5,
    opacity: 0.7,
  },
});
