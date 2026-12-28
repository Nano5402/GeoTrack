import { Redirect } from 'expo-router';

import { useApp } from '@/hooks/useApp';
import AdminRoutesScreen from '@/screens/AdminRoutesScreen';

export default function RoutesRoute() {
  const { profile } = useApp();
  if (profile?.role !== 'supervisor') return <Redirect href="/" />;
  return <AdminRoutesScreen />;
}
