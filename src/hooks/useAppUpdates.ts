import { useContext } from 'react';

import { UpdateContext } from '@/context/update-context';

export function useAppUpdates() {
  const value = useContext(UpdateContext);
  if (!value) {
    throw new Error('useAppUpdates debe usarse dentro de <UpdateProvider>.');
  }
  return value;
}
