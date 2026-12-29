import { Ionicons } from '@expo/vector-icons';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HudBackdrop } from '@/components/HudBackdrop';
import { useApp } from '@/hooks/useApp';
import { colors, radius, spacing, typography } from '@/theme';

function GlobalErrorBanner() {
  const { error, clearError } = useApp();
  if (!error) return null;
  return (
    <View style={styles.errorBanner} accessibilityRole="alert">
      <Ionicons name="alert-circle" size={18} color={colors.danger} />
      <Text style={styles.errorText}>{error}</Text>
      <Pressable
        onPress={clearError}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Cerrar aviso de error"
      >
        <Ionicons name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

export function Screen({
  children,
  scroll = true,
  refreshing = false,
  onRefresh,
  contentContainerStyle,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();

  if (!scroll) {
    return (
      <View style={styles.root}>
        <HudBackdrop />
        <View
          style={[
            styles.staticContent,
            { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom },
            contentContainerStyle,
          ]}
        >
          <GlobalErrorBanner />
          {children}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <HudBackdrop />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.sm },
          contentContainerStyle,
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressBackgroundColor={colors.surface}
            />
          ) : undefined
        }
      >
        <GlobalErrorBanner />
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    flex: 1,
  },
  staticContent: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl + spacing.lg,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255, 123, 123, 0.36)',
  },
  errorText: {
    flex: 1,
    color: colors.text,
    fontSize: typography.tiny,
    lineHeight: 17,
  },
});
