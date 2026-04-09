import React, { useRef, useEffect } from 'react';
import { Animated, ScrollView, Text, StyleSheet, View } from 'react-native';
import { WordToken } from '../hooks/useAuraBridge';
import { EMOTION_COLORS, EmotionKey } from '../constants/emotions';

interface Props {
  tokens: WordToken[];
  isActive: boolean;
}

export default function TranscriptBlurb({ tokens, isActive }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const heightAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(heightAnim, {
      toValue: isActive ? 130 : 0,
      duration: 350,
      useNativeDriver: false,
    }).start();
  }, [isActive]);

  useEffect(() => {
    if (tokens.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [tokens.length]);

  return (
    <Animated.View style={[styles.wrapper, { height: heightAnim }]}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.text}>
          {tokens.map((token, i) => {
            const style = EMOTION_COLORS[token.emotion as EmotionKey] || EMOTION_COLORS.neutral;
            return (
              <Text
                key={i}
                style={{
                  color: style.color,
                  fontWeight: style.weight as any,
                  fontStyle: style.italic ? 'italic' : 'normal',
                  opacity: 0.4 + token.confidence * 0.6,
                  fontSize: 15,
                  lineHeight: 24,
                }}
              >
                {token.word}{' '}
              </Text>
            );
          })}
        </Text>
        {tokens.length === 0 && isActive && (
          <Text style={styles.listening}>listening...</Text>
        )}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    overflow: 'hidden',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 8,
  },
  text: {
    flexWrap: 'wrap',
  },
  listening: {
    color: '#444',
    fontSize: 13,
    fontStyle: 'italic',
    letterSpacing: 1,
  },
});
