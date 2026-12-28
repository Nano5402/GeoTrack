import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BootScreen } from '@/components/BootScreen';
import { useApp } from '@/hooks/useApp';
import { isPastDue } from '@/lib/geo';
import { colors, gradients } from '@/theme';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

function TabIcon({
  name,
  focused,
  color,
  accent,
}: {
  name: IoniconName;
  focused: boolean;
  color: string;
  accent: string;
}) {
  return (
    <View
      style={[
        styles.iconWrap,
        focused && {
          backgroundColor: `${accent}1F`,
          borderColor: `${accent}59`,
          shadowColor: accent,
        },
      ]}
    >
      <Ionicons name={name} size={19} color={color} />
    </View>
  );
}

export default function TabsLayout() {
  const { booting, profile, requests } = useApp();
  const insets = useSafeAreaInsets();

  if (booting) {
    return <BootScreen label="Preparando tu jornada" />;
  }

  if (!profile) return <Redirect href="/login" />;

  const isAdmin = profile.role === 'supervisor';
  const accent = isAdmin ? colors.cyan : colors.primary;
  const pending = requests.filter(
    (request) => request.status === 'pending' && !isPastDue(request.dueAt),
  ).length;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: accent,
        tabBarInactiveTintColor: colors.faint,
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          height: 68 + insets.bottom,
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 8),
          elevation: 0,
        },
        tabBarBackground: () => (
          <View style={styles.tabBg}>
            <LinearGradient
              colors={gradients.nav}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={[
                'rgba(56, 217, 255, 0)',
                isAdmin ? 'rgba(56, 217, 255, 0.45)' : 'rgba(45, 240, 181, 0.45)',
                'rgba(56, 217, 255, 0)',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.tabTopLine}
            />
          </View>
        ),
        tabBarLabelStyle: {
          fontSize: 9.5,
          lineHeight: 13,
          fontWeight: '800',
          letterSpacing: 0,
          marginTop: 2,
        },
        tabBarItemStyle: {
          paddingVertical: 0,
        },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: isAdmin ? 'Mapa' : 'Inicio',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={isAdmin ? (focused ? 'map' : 'map-outline') : focused ? 'home' : 'home-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="recorridos"
        options={{
          title: 'Recorridos',
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={focused ? 'navigate' : 'navigate-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="fotos"
        options={{
          title: 'Fotos',
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={focused ? 'images' : 'images-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="historial"
        options={{
          title: 'Historial',
          href: isAdmin ? null : undefined,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={focused ? 'time' : 'time-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="solicitudes"
        options={{
          title: 'Solicitudes',
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.danger,
            color: colors.white,
            fontSize: 9,
            fontWeight: '800',
            borderWidth: 2,
            borderColor: '#07101F',
          },
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={focused ? 'camera' : 'camera-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="usuarios"
        options={{
          title: 'Usuarios',
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={focused ? 'people' : 'people-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="perfil"
        options={{
          title: 'Perfil',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name={focused ? 'person' : 'person-outline'}
              focused={focused}
              color={typeof color === 'string' ? color : colors.faint}
              accent={accent}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBg: {
    flex: 1,
    backgroundColor: '#07101F',
  },
  tabTopLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
  },
  iconWrap: {
    width: 40,
    height: 26,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
});
