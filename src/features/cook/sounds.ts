import type { AlarmSoundId } from '@/lib/prefs'

/**
 * The alarm sounds. `file` is the bundled name the notification plays (listed in app.json), and
 * `source` is the same file for the in-app player. Regenerate with scripts/generate-alarm-sounds.py.
 */
export const ALARM_SOUNDS: Record<AlarmSoundId, { label: string; file: string; source: number }> = {
  bell: {
    label: 'Bell',
    file: 'alarm_bell.wav',
    source: require('../../../assets/sounds/alarm_bell.wav'),
  },
  chimes: {
    label: 'Chimes',
    file: 'alarm_chimes.wav',
    source: require('../../../assets/sounds/alarm_chimes.wav'),
  },
  marimba: {
    label: 'Marimba',
    file: 'alarm_marimba.wav',
    source: require('../../../assets/sounds/alarm_marimba.wav'),
  },
  beeps: {
    label: 'Beeps',
    file: 'alarm_beeps.wav',
    source: require('../../../assets/sounds/alarm_beeps.wav'),
  },
}
