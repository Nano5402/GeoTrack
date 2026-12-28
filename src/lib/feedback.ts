import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

function canVibrate() {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

export function hapticTap() {
  if (!canVibrate()) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}

export function hapticSuccess() {
  if (!canVibrate()) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
    () => undefined,
  );
}
