import { useApp } from '@/hooks/useApp';
import AdminMapScreen from '@/screens/AdminMapScreen';
import WorkerHome from '@/screens/WorkerHome';

export default function HomeRoute() {
  const { profile } = useApp();
  if (profile?.role === 'supervisor') return <AdminMapScreen />;
  return <WorkerHome />;
}
