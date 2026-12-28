import { useApp } from '@/hooks/useApp';
import AdminRequestsScreen from '@/screens/AdminRequestsScreen';
import WorkerRequestsScreen from '@/screens/WorkerRequestsScreen';

export default function RequestsRoute() {
  const { profile } = useApp();
  if (profile?.role === 'supervisor') return <AdminRequestsScreen />;
  return <WorkerRequestsScreen />;
}
