import { Alert, Platform } from 'react-native'

/** Asks before something that can't be undone; runs `onConfirm` only on a yes. */
export function confirmAction(opts: {
  title: string
  message: string
  action: string
  onConfirm: () => void
}) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${opts.title}\n\n${opts.message}`)) opts.onConfirm()
  } else {
    Alert.alert(opts.title, opts.message, [
      { text: 'Cancel', style: 'cancel' },
      { text: opts.action, style: 'destructive', onPress: opts.onConfirm },
    ])
  }
}
