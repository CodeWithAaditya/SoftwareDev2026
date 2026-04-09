export type EmotionKey = 'angry' | 'happy' | 'sad' | 'fearful' | 'excited' | 'neutral' | 'surprised';

export const EMOTION_COLORS: Record<EmotionKey, { color: string; weight: 'bold' | 'normal' | '300'; italic: boolean }> = {
  angry:     { color: '#E53935', weight: 'bold',   italic: false },
  happy:     { color: '#FFB300', weight: 'normal',  italic: false },
  sad:       { color: '#5C6BC0', weight: 'normal',  italic: true  },
  fearful:   { color: '#8E24AA', weight: '300',     italic: false },
  excited:   { color: '#FB8C00', weight: 'bold',   italic: false },
  neutral:   { color: '#757575', weight: 'normal',  italic: false },
  surprised: { color: '#00897B', weight: 'bold',   italic: false },
};

export const EMOTION_EMOJIS: Record<EmotionKey, string> = {
  angry:     '😤',
  happy:     '😊',
  sad:       '😔',
  fearful:   '😰',
  excited:   '🤩',
  neutral:   '😐',
  surprised: '😮',
};

export const EMOTION_DESCRIPTIONS: Record<EmotionKey, string> = {
  angry:     'tense, frustrated, hostile',
  happy:     'warm, positive, cheerful',
  sad:       'low energy, dejected',
  fearful:   'nervous, anxious, uncertain',
  excited:   'high energy, enthusiastic',
  neutral:   'no strong emotion detected',
  surprised: 'unexpected, startled',
};

export type UrgencyLevel = 'critical' | 'social' | 'contextual';

export const URGENCY_COLORS: Record<UrgencyLevel, string> = {
  critical:   '#F44336',
  social:     '#FFC107',
  contextual: '#757575',
};

export const SOUND_ICONS: Record<string, string> = {
  fire_alarm:    '🔥',
  smoke_detector:'🚨',
  co_detector:   '⚠️',
  siren:         '🚑',
  glass_breaking:'💥',
  gunshot:       '⚡',
  car_horn:      '📢',
  doorbell:      '🔔',
  knock:         '🚪',
  phone_ringing: '📱',
  telephone:     '📱',
  baby_crying:   '👶',
  dog_barking:   '🐕',
  applause:      '👏',
  microwave:     '⏱️',
  music:         '🎵',
  ambient:       '🔊',
  tonal_sound:   '🔉',
  loud_sound:    '📢',
  default:       '🔊',
};
