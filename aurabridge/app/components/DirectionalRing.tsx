import React, { useEffect, useRef } from 'react';
import { Animated, View, StyleSheet } from 'react-native';
import { UrgencyLevel, URGENCY_COLORS } from '../constants/emotions';

// Geometry
// ─────────────────────────────────────────────────────────────────────────────
// Container is 260×260.  The visible ring is shrunk to RING=220 so there is
// 20px of room on every side for outward-pointing spikes.
//
//   outerRing radius  = (RING - 4) / 2  = 108
//   ring-edge y-coord = CONTAINER/2 - outerRing_radius  = 22   (12-o'clock)
//   spike inner end   = ring-edge - SPIKE_GAP            = 20
//
//   For a spike of height h:  marginTop = INNER_Y - h
//   h=H_MAX=16 → marginTop=4,  spike at y=[4..20]  ✓  (within container)
//   h=H_MIN=5  → marginTop=15, spike at y=[15..20] ✓
// ─────────────────────────────────────────────────────────────────────────────

const CONTAINER = 260;
const RING      = 220;
const N         = 24;                              // number of spikes
const STEP      = 360 / N;                        // 15° per spike

const OUTER_R   = (RING - 4) / 2;                 // 108
const RING_Y    = CONTAINER / 2 - OUTER_R;        // 22  (ring edge at 12-o'clock)
const SPIKE_GAP = 2;
const INNER_Y   = RING_Y - SPIKE_GAP;             // 20  (spike inner end)
const H_MAX     = 16;
const H_MIN     = 5;

interface Props {
  directionDeg: number;
  energy: number;
  urgency: UrgencyLevel;
  isActive: boolean;
}

function spikeMetrics(
  i: number,
  dir: number,
  energy: number,
  active: boolean,
): { opacity: number; h: number } {
  const base = active ? 0.18 : 0.10;

  // No direction signal → uniform low-level pulse
  if (dir < 0) {
    const h = Math.round(H_MIN + energy * (H_MAX - H_MIN));
    return { opacity: base + energy * 0.25, h: Math.max(h, H_MIN) };
  }

  const angle = i * STEP;
  let diff = Math.abs(angle - dir);
  if (diff > 180) diff = 360 - diff;

  let opacity: number;
  let t: number;   // 0–1, drives height interpolation

  if (diff < STEP * 0.5) {
    // Spike closest to the direction — tallest and brightest
    opacity = Math.min(0.92, 0.55 + energy * 0.37);
    t = 1.0;
  } else if (diff < 30) {
    // Adjacent spikes — smooth falloff creating a spread cone
    const f = 1 - diff / 30;
    opacity = 0.22 + f * 0.42 + energy * 0.18;
    t = 0.45 + f * 0.55;
  } else if (diff < 70) {
    // Shoulder spikes — subtle presence
    const f = 1 - (diff - 30) / 40;
    opacity = 0.10 + f * 0.12;
    t = f * 0.35;
  } else {
    // Opposite side — ambient minimum
    opacity = base;
    t = 0;
  }

  return { opacity, h: Math.round(H_MIN + t * (H_MAX - H_MIN)) };
}

export default function DirectionalRing({ directionDeg, energy, urgency, isActive }: Props) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.03, duration: 1500, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.97, duration: 1500, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);

  const base  = URGENCY_COLORS[urgency] ?? URGENCY_COLORS.contextual;
  const color = isActive ? base : URGENCY_COLORS.contextual;

  return (
    <Animated.View style={[styles.container, { transform: [{ scale: pulse }] }]}>

      {/* Outer glow ring */}
      <View style={[styles.outerRing, { borderColor: color }]} />

      {/* Spikes radiating outward from the ring */}
      {Array.from({ length: N }).map((_, i) => {
        const { opacity, h } = spikeMetrics(i, directionDeg, energy, isActive);
        return (
          <View
            key={i}
            style={[styles.spoke, { transform: [{ rotate: `${i * STEP}deg` }] }]}
          >
            <View
              style={{
                width: 2,
                height: h,
                marginTop: INNER_Y - h,   // positions spike just outside ring edge
                borderRadius: 1,
                backgroundColor: color,
                opacity,
              }}
            />
          </View>
        );
      })}

      {/* Inner ring border */}
      <View style={[styles.innerRing, { borderColor: color, opacity: isActive ? 0.25 : 0.10 }]} />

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
    opacity: 0.18,
  },
  innerRing: {
    position: 'absolute',
    width: RING * 0.72,
    height: RING * 0.72,
    borderRadius: RING * 0.36,
    borderWidth: 1,
  },
  spoke: {
    position: 'absolute',
    width: CONTAINER,
    height: CONTAINER,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
});
