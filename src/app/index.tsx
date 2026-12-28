import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useApp } from '@/hooks/useApp';
import { colors } from '@/theme';

export default function IndexScreen() {
  const { booting, profile } = useApp();

  if (booting) {
    return (
      <View style={styles.root}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return <Redirect href={profile ? '/(tabs)' : '/login'} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
