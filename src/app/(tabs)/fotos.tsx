import { Redirect } from 'expo-router';

import { useApp } from '@/hooks/useApp';
import AdminPhotosScreen from '@/screens/AdminPhotosScreen';

export default function PhotosRoute() {
  const { profile } = useApp();
  if (profile?.role !== 'supervisor') return <Redirect href="/" />;
  return <AdminPhotosScreen />;
}
