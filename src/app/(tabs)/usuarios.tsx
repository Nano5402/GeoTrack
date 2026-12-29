import { Redirect } from 'expo-router';

import { useApp } from '@/hooks/useApp';
import AdminUsersScreen from '@/screens/AdminUsersScreen';

export default function UsersRoute() {
  const { profile } = useApp();
  if (profile?.role !== 'supervisor') return <Redirect href="/" />;
  return <AdminUsersScreen />;
}
