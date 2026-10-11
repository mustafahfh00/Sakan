import { Alert, Platform } from 'react-native';

// Pop-up messages that work on BOTH the phone and the web version.
// React Native Web doesn't implement Alert.alert, so use the browser's dialogs there.

// "Are you sure?" pop-up with Cancel / Confirm. onConfirm runs only if the user confirms.
// Example: before deleting a listing or blocking someone.
export function confirmAction(options: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${options.title}\n\n${options.message}`)) options.onConfirm();
    return;
  }
  Alert.alert(options.title, options.message, [
    { text: options.cancelLabel, style: 'cancel' },
    { text: options.confirmLabel, style: options.destructive ? 'destructive' : 'default', onPress: options.onConfirm },
  ]);
}

// A simple message with an OK button (e.g. "Report sent").
export function notify(message: string) {
  if (Platform.OS === 'web') {
    globalThis.alert?.(message);
    return;
  }
  Alert.alert(message);
}
