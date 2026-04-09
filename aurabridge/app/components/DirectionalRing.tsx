import React, { useEffect, useRef } from 'react';
import { Animated, View, StyleSheet } from 'react-native';
import { UrgencyLevel, URGENCY_COLORS } from '../constants/emotions';

const SIZE = 260;
const NUM_SECTORS = 12;
const SECTOR_ANGLE = 360 / NUM_SECTORS;

interface Props {
  directionDeg: number;
  energy: number;
  urgency: UrgencyLevel;
  isActive: boolean;
}

function getOpacity(sectorIndex: number, directionDeg: number, energy: number): number {
  const base = isActive ? 0.15 : 0.08;
  if (directionDeg < 0) return base + energy * 0.25;
  const sectorAngle = sectorIndex * SECTOR_ANGLE;
  let diff = Math.abs(sectorAngle - directionDeg);
  if (diff > 180) diff = 360 - diff;
  if (diff < 15)  return 0.15 + energy * 0.85;
  if (diff < 45)  return 0.12 + energy * 0.5;
  if (diff < 90)  return 0.08 + energy * 0.2;
  return 0.06;
}

// We need isActive in getOpacity — fix by making it a closure inside the component
export default function DirectionalRing({ directionDeg, energy, urgency, isActive }: Props) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.04, duration: 1400, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.97, duration: 1400, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);

  const color = URGENCY_COLORS[urgency] ?? URGENCY_COLORS.contextual;
  const activeColor = isActive ? color : URGENCY_COLORS.contextual;

  const sectorOpacity = (i: number): number => {
    const base = isActive ? 0.15 : 0.08;
    if (directionDeg < 0) return base + energy * 0.25;
    const sectorAngle = i * SECTOR_ANGLE;
    let diff = Math.abs(sectorAngle - directionDeg);
    if (diff > 180) diff = 360 - diff;
    if (diff < 15)  return 0.15 + energy * 0.85;
    if (diff < 45)  return 0.12 + energy * 0.5;
    if (diff < 90)  return 0.08 + energy * 0.2;
    return 0.06;
  };

  return (
    <Animated.View style={[styles.container, { transform: [{ scale: pulse }] }]}>
      {/* Outer glow ring */}
      <View style={[styles.outerRing, { borderColor: activeColor }]} />

      {/* 12 sector bars arranged radially */}
      {Array.from({ length: NUM_SECTORS }).map((_, i) => {
        const rotateDeg = i * SECTOR_ANGLE;
        const opacity = sectorOpacity(i);
        return (
          <View
            key={i}
            style={[
              styles.sectorWrapper,
              { transform: [{ rotate: `${rotateDeg}deg` }] },
            ]}
          >
            <View
              style={[
                styles.sectorBar,
                { backgroundColor: activeColor, opacity },
              ]}
            />
          </View>
        );
      })}

      {/* Inner ring border */}
      <View style={[styles.innerRing, { borderColor: activeColor, opacity: isActive ? 0.2 : 0.08 }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerRing: {
    position: 'absolute',
    width: SIZE - 4,
    height: SIZE - 4,
    borderRadius: (SIZE - 4) / 2,
    borderWidth: 1,
    opacity: 0.15,
  },
  innerRing: {
    position: 'absolute',
    width: SIZE * 0.72,
    height: SIZE * 0.72,
    borderRadius: SIZE * 0.36,
    borderWidth: 1,
  },
  sectorWrapper: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'flex-start',
    // Rotate around center — paddingTop pushes bar to the outer edge
  },
  sectorBar: {
    marginTop: 14,
    width: 3,
    height: 22,
    borderRadius: 2,
  },
});
