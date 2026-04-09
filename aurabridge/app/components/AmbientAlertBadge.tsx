import React, { useEffect, useRef } from 'react';
import { Animated, Text, StyleSheet, View, ScrollView } from 'react-native';
import { AmbientAlert } from '../hooks/useAuraBridge';
import { URGENCY_COLORS } from '../constants/emotions';

function Badge({ alert }: { alert: AmbientAlert }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-10)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 8 }),
    ]).start();

    if (alert.urgency === 'critical') {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, { toValue: 0.6, duration: 400, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 1, duration: 400, useNativeDriver: true }),
        ])
      );
      pulse.start();
    }
  }, []);

  const borderColor = URGENCY_COLORS[alert.urgency];

  return (
    <Animated.View style={[styles.badge, { borderColor, opacity, transform: [{ translateY }] }]}>
      <Text style={styles.icon}>{alert.icon}</Text>
      <Text style={[styles.label, { color: borderColor }]}>{alert.label.toUpperCase()}</Text>
    </Animated.View>
  );
}

export default function AmbientAlertBadges({ alerts }: { alerts: AmbientAlert[] }) {
  if (alerts.length === 0) return <View style={styles.empty} />;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.container}
      style={styles.scroll}
    >
      {alerts.map(alert => (
        <Badge key={alert.id} alert={alert} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    maxHeight: 52,
  },
  empty: {
    height: 52,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
    paddingVertical: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    gap: 6,
  },
  icon: {
    fontSize: 14,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
});
