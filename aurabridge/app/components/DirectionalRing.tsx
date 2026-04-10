import React, { useEffect, useRef } from 'react';
import { Animated, View, StyleSheet } from 'react-native';
import { UrgencyLevel, URGENCY_COLORS } from '../constants/emotions';

// Geometry
// ─────────────────────────────────────────────────────────────────────────────
// Container 260×260.  Ring shrunk to RING=220 so there are 20px on each side
// for outward spikes — no overflow hacks needed.
//
//   outerRing radius  = (RING - 4) / 2  = 108
//   ring-edge y-coord = CONTAINER/2 - 108 = 22   (12-o'clock in container)
//   spike inner end   = ring-edge - SPIKE_GAP = 20
//
//   marginTop for spike of height h  =  INNER_Y - h
//   h=H_ACTIVE=22 → marginTop=-2  … just inside container edge (fine)
//   h=H_MAX=16    → marginTop=4   ✓
//   h=H_MIN=5     → marginTop=15  ✓
// ─────────────────────────────────────────────────────────────────────────────

const CONTAINER  = 260;
const RING       = 220;
const N          = 24;
const STEP       = 360 / N;

const OUTER_R    = (RING - 4) / 2;           // 108
const RING_Y     = CONTAINER / 2 - OUTER_R;  // 22
const SPIKE_GAP  = 2;
const INNER_Y    = RING_Y - SPIKE_GAP;       // 20

const H_MAX      = 16;   // normal max spike height
const H_ACTIVE   = 22;   // taller spikes when sound is active
const H_MIN      = 5;

// Colour used exclusively when a real sound is detected and the ring
// points right.  Cyan stands out clearly against the dark background and
// is distinct from the urgency palette (red / amber / grey).
const SOUND_COLOR = '#4DD0E1';

interface Props {
  directionDeg: number;
  energy: number;
  urgency: UrgencyLevel;
  isActive: boolean;       // conversation in progress
  soundActive: boolean;    // non-ambient sound currently detected
}

function spikeMetrics(
  i: number,
  dir: number,
  energy: number,
  convActive: boolean,
  soundActive: boolean,
): { opacity: number; h: number } {
  const hMax   = soundActive ? H_ACTIVE : H_MAX;
  const base   = (convActive || soundActive) ? 0.20 : 0.10;

  // No direction → uniform ambient pulse
  if (dir < 0) {
    const h = Math.round(H_MIN + energy * (hMax - H_MIN));
    return { opacity: base + energy * 0.25, h: Math.max(h, H_MIN) };
  }

  const angle = i * STEP;
  let diff = Math.abs(angle - dir);
  if (diff > 180) diff = 360 - diff;

  let opacity: number;
  let t: number;

  if (diff < STEP * 0.5) {
    // Closest spike — tallest, most opaque
    opacity = soundActive
      ? Math.min(1.0, 0.80 + energy * 0.20)
      : Math.min(0.92, 0.55 + energy * 0.37);
    t = 1.0;
  } else if (diff < 30) {
    const f = 1 - diff / 30;
    opacity = (soundActive ? 0.35 : 0.22) + f * 0.42 + energy * 0.18;
    t = 0.45 + f * 0.55;
  } else if (diff < 70) {
    const f = 1 - (diff - 30) / 40;
    opacity = 0.10 + f * (soundActive ? 0.18 : 0.12);
    t = f * 0.35;
  } else {
    opacity = base;
    t = 0;
  }

  return { opacity, h: Math.round(H_MIN + t * (hMax - H_MIN)) };
}

export default function DirectionalRing({ directionDeg, energy, urgency, isActive, soundActive }: Props) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const amplitude = soundActive ? 1.05 : 1.03;
    const duration  = soundActive ? 900  : 1500;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: amplitude,  duration, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1 - (amplitude - 1), duration, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [soundActive]);

  // Colour priority: sound detected → cyan; conversation active → urgency colour; idle → grey
  const urgencyColor = URGENCY_COLORS[urgency] ?? URGENCY_COLORS.contextual;
  const color = soundActive
    ? SOUND_COLOR
    : isActive
      ? urgencyColor
      : URGENCY_COLORS.contextual;

  const ringOpacity = soundActive ? 0.45 : 0.18;

  return (
    <Animated.View style={[styles.container, { transform: [{ scale: pulse }] }]}>

      {/* Outer glow ring */}
      <View style={[styles.outerRing, { borderColor: color, opacity: ringOpacity }]} />

      {/* Spikes radiating outward */}
      {Array.from({ length: N }).map((_, i) => {
        const { opacity, h } = spikeMetrics(i, directionDeg, energy, isActive, soundActive);
        return (
          <View
            key={i}
            style={[styles.spoke, { transform: [{ rotate: `${i * STEP}deg` }] }]}
          >
            <View
              style={{
                width: soundActive ? 3 : 2,
                height: h,
                marginTop: INNER_Y - h,
                borderRadius: 1.5,
                backgroundColor: color,
                opacity,
              }}
            />
          </View>
        );
      })}

      {/* Inner ring */}
      <View style={[
        styles.innerRing,
        {
          borderColor: color,
          opacity: soundActive ? 0.35 : isActive ? 0.25 : 0.10,
          borderWidth: soundActive ? 1.5 : 1,
        },
      ]} />

    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: CONTAINER,
    height: CONTAINER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerRing: {
    position: 'absolute',
    width: RING - 4,
    height: RING - 4,
    borderRadius: OUTER_R,
    borderWidth: 1,
  },
  innerRing: {
    position: 'absolute',
    width: RING * 0.72,
    height: RING * 0.72,
    borderRadius: RING * 0.36,
  },
  spoke: {
    position: 'absolute',
    width: CONTAINER,
    height: CONTAINER,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
});
